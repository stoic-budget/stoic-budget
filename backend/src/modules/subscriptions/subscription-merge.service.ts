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
import { bankStatementSql } from '../ledger/moved-rows';
import { advancePastCharge, paidCharges } from './advance-past-charge';
import { settledDateOf } from './charge-calendar.util';
import { toDay } from './subscription-charge-row';
import { rememberDismissedVendors } from './subscription-dismissals';
import { forgetPayeeRule, rejectedRows } from './subscription-links';
import { hardlySame, matchHandPayments, surelySame } from './subscription-merge-match';
import {
  chargeDates,
  chargeMeta,
  learnPayeeRule,
  paymentOf,
  SubscriptionsService,
  subscriptionSnapshot,
} from './subscriptions.service';

/** A payment being merged: one already recorded, a row, or (once linked) both. */
interface Payment {
  id: string;
  day: string;
  amount: number;
  currency: string;
  charge?: SubscriptionCharge;
  row?: Transaction;
  byHand: boolean;
}

const recordedPayment = (charge: SubscriptionCharge, byHand: boolean): Payment => ({
  id: charge.id,
  day: toDay(charge.chargeDate) ?? '',
  amount: charge.amount,
  currency: charge.currency,
  charge,
  byHand,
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
    const done = await this.dataSource.transaction(async manager => {
      const { source, target } = await this.lockBoth(manager, sourceId, targetId, workspaceId);
      const removed = subscriptionSnapshot(source);
      const before = chargeDates(target);
      const { rows, payeeRows } = await this.mergeableRows(manager, source, target);
      const { landed, dropped, toCheck } = await this.movePayments(manager, source, target, rows);

      // Also for the rows left out and those the target already had: the payee is the same.
      for (const row of payeeRows) await learnPayeeRule(manager, target, row);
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
        payeeRows.map(row => row.vendorNormalized ?? row.counterpartyName),
      );
      return { removed, target, before, landed, dropped, toCheck };
    });

    const { removed, target, before, landed, dropped, toCheck } = done;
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
        dropped: dropped.map(chargeMeta),
        toCheck,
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
    return { toCheck };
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
    // Compared as stored: the same id can be written in capitals.
    if (target.id === source.id || target.status === SubscriptionStatus.CANCELLED) {
      throw new BadRequestException(appError('SUBSCRIPTION_MERGE_TARGET_INVALID'));
    }
    return { source, target };
  }

  /**
   * The rows detection found and those already recorded on the source, oldest
   * first: `payeeRows` less the ones that are a third subscription's payment or
   * were refused for either of the two, `rows` also less the target's own.
   */
  private async mergeableRows(
    manager: EntityManager,
    source: Subscription,
    target: Subscription,
  ): Promise<{ rows: Transaction[]; payeeRows: Transaction[] }> {
    const { workspaceId } = source;
    const charges = manager.getRepository(SubscriptionCharge);
    const recorded = await charges.find({ where: { workspaceId, subscriptionId: source.id } });
    const detected = source.detectionMeta?.transactionIds;
    const ids = [
      ...(Array.isArray(detected) ? detected : []),
      ...recorded.map(charge => charge.transactionId),
    ].filter((id): id is string => typeof id === 'string');
    if (ids.length === 0) return { rows: [], payeeRows: [] };

    const found = await manager.getRepository(Transaction).find({
      where: { workspaceId, id: In(ids) },
      order: { transactionDate: 'ASC' },
    });
    const booked = await charges.find({ where: { workspaceId, transactionId: In(ids) } });
    const refused = new Set([
      ...(await rejectedRows(manager, source)),
      ...(await rejectedRows(manager, target)),
    ]);
    const paidTo = new Map(booked.map(charge => [charge.transactionId, charge.subscriptionId]));
    const payeeRows = found.filter(
      row => !refused.has(row.id) && [undefined, source.id, target.id].includes(paidTo.get(row.id)),
    );
    return { rows: payeeRows.filter(row => paidTo.get(row.id) !== target.id), payeeRows };
  }

  /**
   * The source's payments on the target, each once. A payment typed in or read
   * from a receipt is linked to its bank row; one surely there on both sides
   * stays the target's. `toCheck` counts what a person has to look at: a row
   * that could be a payment already there is left out, to be linked from the
   * card, and one they typed in is kept, since nothing else remembers it.
   */
  private async movePayments(
    manager: EntityManager,
    source: Subscription,
    target: Subscription,
    rows: Transaction[],
  ): Promise<{ landed: SubscriptionCharge[]; dropped: SubscriptionCharge[]; toCheck: number }> {
    const { workspaceId } = target;
    const charges = manager.getRepository(SubscriptionCharge);
    const onTarget = await charges.find({ where: { workspaceId, subscriptionId: target.id } });
    const typedIn = await charges.find({
      where: { workspaceId, subscriptionId: source.id, transactionId: IsNull() },
    });
    const entries = await ownEntries(manager, workspaceId, [
      ...onTarget.map(charge => charge.transactionId),
      ...rows.map(row => row.id),
    ]);
    const kept = onTarget.map(charge =>
      recordedPayment(charge, !charge.transactionId || entries.has(charge.transactionId)),
    );
    const arriving = rows.map((row): Payment => {
      const { chargeDate: day, amount, currency } = paymentOf(row);
      return { id: row.id, day, amount, currency, row, byHand: entries.has(row.id) };
    });
    const landing = new Set<Payment>();
    const dropped: SubscriptionCharge[] = [];
    let toCheck = 0;

    // Typed in or from a receipt: the target may have the same payment in any form.
    const entered = [
      ...typedIn.map(charge => recordedPayment(charge, true)),
      ...arriving.filter(payment => payment.byHand),
    ];
    const known = matchHandPayments(entered, kept, target);
    for (const payment of entered) {
      const same = kept.find(own => own.id === known.pairs.get(payment.id));
      if (same && payment.row && !same.charge?.transactionId && !hardlySame(payment, same)) {
        same.row = payment.row;
        landing.add(same);
      } else if (same && surelySame(payment, same)) {
        if (payment.charge) dropped.push(payment.charge);
      } else {
        if (same || known.unclear.has(payment.id)) toCheck += 1;
        if (payment.charge || !(same || known.unclear.has(payment.id))) landing.add(payment);
      }
    }

    // From the bank: the payment it settles may be one of those, on either side.
    const bank = arriving.filter(payment => !payment.byHand);
    const byHand = [...new Set([...kept, ...landing])].filter(payment => payment.byHand);
    const settled = matchHandPayments(
      [...kept.filter(own => !own.byHand), ...bank],
      byHand,
      target,
    );
    let latestBankDay: string | null = null;
    for (const payment of bank) {
      const same = byHand.find(own => own.id === settled.pairs.get(payment.id));
      if (settled.unclear.has(payment.id) || (same && hardlySame(payment, same))) {
        toCheck += 1;
        continue;
      }
      if (same) same.row = payment.row;
      landing.add(same ?? payment);
      latestBankDay = payment.day;
    }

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

    // Dates are worked out on the schedule as it was, not as each payment moves it.
    const schedule = { nextChargeDate: target.nextChargeDate, frequency: target.frequency };
    if (!target.nextChargeDate && latestBankDay) {
      // The bank's latest day sets the schedule, not the day of an old receipt.
      this.subscriptions.advancePastCharge(target, latestBankDay);
    }
    const landed: SubscriptionCharge[] = [];
    for (const { charge, row, day } of landing) {
      const paid = row ? paymentOf(row) : { chargeDate: day };
      const replaced = charge?.transactionId;
      const saved = await charges.save(
        Object.assign(charge ?? charges.create(), {
          workspaceId,
          subscriptionId: target.id,
          expectedAmount: target.amount,
          expectedDate: settledDateOf(schedule, paid.chargeDate),
          // Older payments came at older prices: none of them is a price change of the kept one.
          matchStatus: SubscriptionChargeMatchStatus.MATCHED,
          ...paid,
        }),
      );
      landed.push(saved);
      if (row) await this.subscriptions.categoriseForBudget(manager, target, row);
      if (replaced) await forgetPayeeRule(manager, target, replaced);
      // Like a payment booked by hand: one before the next charge pays it early (#1361).
      advancePastCharge(target, paid.chargeDate, await paidCharges(manager, target));
    }
    return { landed, dropped, toCheck };
  }
}

/** Which of the rows a person entered (an expense, a receipt) rather than a bank's statement. */
async function ownEntries(
  manager: EntityManager,
  workspaceId: string,
  ids: Array<string | null>,
): Promise<Set<string>> {
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT t.id FROM transactions t
       JOIN statements s ON s.id = t.statement_id AND s.workspace_id = t.workspace_id
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[]) AND NOT (${bankStatementSql('s')})`,
    [workspaceId, ids.filter(Boolean)],
  );
  return new Set(rows.map(row => row.id));
}
