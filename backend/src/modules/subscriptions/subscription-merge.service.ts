import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type DataSource, type EntityManager, In, IsNull } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { SubscriptionMergeResult } from '../../contracts';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Subscription, SubscriptionStatus } from '../../entities/subscription.entity';
import {
  SubscriptionCharge,
  SubscriptionChargeMatchStatus,
} from '../../entities/subscription-charge.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { settledDateOf } from './charge-calendar.util';
import { toDay } from './subscription-charge-row';
import { rememberDismissedVendors } from './subscription-dismissals';
import { rejectedRows } from './subscription-links';
import { matchHandPayments } from './subscription-merge-match';
import {
  chargeDates,
  chargeMeta,
  learnPayeeRule,
  paymentOf,
  SubscriptionsService,
  subscriptionSnapshot,
} from './subscriptions.service';

const dayOfCharge = (charge: SubscriptionCharge) => ({
  id: charge.id,
  day: toDay(charge.chargeDate) ?? '',
});

/**
 * "This detected subscription is one I already keep": its payments, and the
 * payee whose later rows become payments, go to the kept one; the detected one
 * is removed and its vendor remembered. The kept one's own fields stay as they
 * are. One database transaction: all of it happens or none.
 */
@Injectable()
export class SubscriptionMergeService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async merge(
    sourceId: string,
    targetId: string,
    workspaceId: string,
    userId: string,
  ): Promise<SubscriptionMergeResult> {
    if (sourceId === targetId) {
      throw new BadRequestException(appError('SUBSCRIPTION_MERGE_TARGET_INVALID'));
    }
    const done = await this.dataSource.transaction(async manager => {
      const { source, target } = await this.lockBoth(manager, sourceId, targetId, workspaceId);
      const removed = subscriptionSnapshot(source);
      const before = chargeDates(target);
      const rows = await this.mergeableRows(manager, source, target);
      const { landed, leftOut } = await this.movePayments(manager, source, target, rows);

      // Also for the rows left out: they are the same payee's, only which payment is open.
      for (const row of rows) await learnPayeeRule(manager, target, row);
      await manager.query(
        `INSERT INTO subscription_payees (workspace_id, subscription_id, payee_id)
         SELECT workspace_id, $2, payee_id FROM subscription_payees
          WHERE subscription_id = $1 AND workspace_id = $3
         ON CONFLICT (subscription_id, payee_id) DO NOTHING`,
        [sourceId, targetId, workspaceId],
      );
      await manager.getRepository(Subscription).save(target);
      await manager.getRepository(Subscription).remove(source);
      await rememberDismissedVendors(
        manager.getRepository(Workspace),
        workspaceId,
        source,
        rows.map(row => row.vendorNormalized ?? row.counterpartyName),
      );
      return { removed, target, before, landed, leftOut };
    });

    const { removed, target, before, landed, leftOut } = done;
    const common = {
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.SUBSCRIPTION,
    };
    await this.subscriptions.audit({
      ...common,
      entityId: targetId,
      action: AuditAction.UPDATE,
      description: `Merged detected subscription "${removed.vendorName}" into "${target.vendorName}"`,
      diff: { before, after: chargeDates(target) },
      meta: {
        name: target.vendorName,
        change: 'merged',
        merged: { id: sourceId, name: removed.vendorName },
        charges: landed.map(chargeMeta),
        leftOut,
      },
    });
    await this.subscriptions.audit({
      ...common,
      entityId: sourceId,
      action: AuditAction.DELETE,
      description: `Merged detected subscription "${removed.vendorName}" into "${target.vendorName}"`,
      diff: { before: removed, after: null },
      meta: {
        name: removed.vendorName,
        change: 'merged_into',
        mergedInto: { id: targetId, name: target.vendorName },
      },
    });
    return { leftOut };
  }

  /** Both locked, always in the same order, so two merges crossing each other cannot deadlock. */
  private async lockBoth(
    manager: EntityManager,
    sourceId: string,
    targetId: string,
    workspaceId: string,
  ): Promise<{ source: Subscription; target: Subscription }> {
    const locked = new Map<string, Subscription>();
    for (const id of [sourceId, targetId].sort()) {
      locked.set(id, await this.subscriptions.lockSubscription(manager, id, workspaceId));
    }
    const source = locked.get(sourceId) as Subscription;
    const target = locked.get(targetId) as Subscription;
    if (source.status !== SubscriptionStatus.DETECTED) {
      throw new BadRequestException(appError('SUBSCRIPTION_MERGE_SOURCE_NOT_DETECTED'));
    }
    if (target.status === SubscriptionStatus.CANCELLED) {
      throw new BadRequestException(appError('SUBSCRIPTION_MERGE_TARGET_INVALID'));
    }
    return { source, target };
  }

  /**
   * The bank rows detection found and those already recorded on the source,
   * oldest first, less the ones that are another subscription's payment or
   * were refused for either of the two.
   */
  private async mergeableRows(
    manager: EntityManager,
    source: Subscription,
    target: Subscription,
  ): Promise<Transaction[]> {
    const { workspaceId } = source;
    const charges = manager.getRepository(SubscriptionCharge);
    const recorded = await charges.find({ where: { workspaceId, subscriptionId: source.id } });
    const detected = source.detectionMeta?.transactionIds;
    const ids = [
      ...(Array.isArray(detected) ? detected : []),
      ...recorded.map(charge => charge.transactionId),
    ].filter((id): id is string => typeof id === 'string');
    if (ids.length === 0) return [];

    const found = await manager.getRepository(Transaction).find({
      where: { workspaceId, id: In(ids) },
      order: { transactionDate: 'ASC' },
    });
    const booked = await charges.find({ where: { workspaceId, transactionId: In(ids) } });
    const refused = new Set([
      ...(await rejectedRows(manager, source)),
      ...(await rejectedRows(manager, target)),
    ]);
    const taken = new Set(
      booked.filter(charge => charge.subscriptionId !== source.id).map(c => c.transactionId),
    );
    return found.filter(row => !(taken.has(row.id) || refused.has(row.id)));
  }

  /**
   * The source's payments on the target. A row that is a payment recorded by
   * hand is linked to it; one that could be several is left out, since adding
   * it could count one payment twice, and the person links it from the card.
   */
  private async movePayments(
    manager: EntityManager,
    source: Subscription,
    target: Subscription,
    rows: Transaction[],
  ): Promise<{ landed: SubscriptionCharge[]; leftOut: number }> {
    const { workspaceId } = target;
    const charges = manager.getRepository(SubscriptionCharge);
    const kept = await charges.find({ where: { workspaceId, subscriptionId: target.id } });
    const brought = await charges.find({
      where: { workspaceId, subscriptionId: source.id, transactionId: IsNull() },
    });
    const byHand = [...kept.filter(charge => !charge.transactionId), ...brought];
    const linkedAlready = kept.filter(charge => charge.transactionId);
    const { pairs, unclear } = matchHandPayments(
      [
        ...linkedAlready.map(dayOfCharge),
        ...rows.map(row => ({ id: row.id, day: paymentOf(row).chargeDate })),
      ],
      byHand.map(dayOfCharge),
      target,
    );
    // Dates are worked out on the schedule as it was, not as each payment moves it.
    const schedule = { nextChargeDate: target.nextChargeDate, frequency: target.frequency };
    // Older payments came at older prices: none of them is a price change of the kept one.
    const onTarget = (day: string) => ({
      workspaceId,
      subscriptionId: target.id,
      expectedAmount: target.amount,
      expectedDate: settledDateOf(schedule, day),
      matchStatus: SubscriptionChargeMatchStatus.MATCHED,
    });

    // A row is one payment at most: the source lets go of its rows before the target takes them.
    await charges
      .createQueryBuilder()
      .delete()
      .where('workspace_id = :workspaceId AND subscription_id = :sourceId', {
        workspaceId,
        sourceId: source.id,
      })
      .andWhere('transaction_id IS NOT NULL')
      .execute();

    const landed: SubscriptionCharge[] = [];
    for (const row of rows) {
      if (unclear.has(row.id)) continue;
      const paid = paymentOf(row);
      const own = byHand.find(charge => charge.id === pairs.get(row.id)) ?? charges.create();
      Object.assign(own, onTarget(paid.chargeDate), paid);
      landed.push(await charges.save(own));
      await this.subscriptions.categoriseForBudget(manager, target, row);
    }
    // A payment by hand whose bank row the target already has is that same payment.
    const recordedAlready = new Set(linkedAlready.map(charge => pairs.get(charge.id)));
    for (const charge of brought) {
      if (charge.transactionId || recordedAlready.has(charge.id)) continue;
      Object.assign(charge, onTarget(dayOfCharge(charge).day));
      landed.push(await charges.save(charge));
    }
    for (const charge of landed) {
      this.subscriptions.advancePastCharge(target, dayOfCharge(charge).day);
    }
    return { landed, leftOut: rows.filter(row => unclear.has(row.id)).length };
  }
}
