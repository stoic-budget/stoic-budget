import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { billingDayOfCharges } from '../../common/utils/billing-day.util';
import { countedSql } from '../../common/utils/counted-transactions.util';
import { currencyCodeOrDefault, currencyOrOwn } from '../../common/utils/currency.util';
import { formatDecimal, roundToScale } from '../../common/utils/money.util';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import {
  NotificationCategory,
  NotificationSeverity,
  NotificationType,
} from '../../entities/notification.entity';
import {
  Subscription,
  SubscriptionFrequency,
  SubscriptionRiskStatus,
  SubscriptionStatus,
} from '../../entities/subscription.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { nextChargeAfter } from './charge-calendar.util';
import { dismissedVendorsOf, subscriptionVendorKey } from './subscription-dismissals';
import { describePriceChange, type PriceChange, pricedIn } from './subscription-insights.util';
import { vendorsWaitingInReview } from './subscription-waiting-vendors';

@Injectable()
export class SubscriptionDetectionService {
  private readonly logger = new Logger(SubscriptionDetectionService.name);

  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly notificationsService: NotificationsService,
  ) {}

  async runDetection(workspaceId: string): Promise<Subscription[]> {
    const since = new Date();
    since.setMonth(since.getMonth() - 12);

    const transactions = await this.transactionRepository
      .createQueryBuilder('t')
      .select([
        't.id',
        't.counterpartyName',
        't.vendorNormalized',
        't.amount',
        't.transactionDate',
        't.categoryId',
        't.currency',
      ])
      .where('t.workspace_id = :workspaceId', { workspaceId })
      .andWhere('t.transaction_type = :type', { type: TransactionType.EXPENSE })
      .andWhere('t.is_duplicate = false')
      .andWhere('t.transfer_pair_id IS NULL')
      .andWhere(countedSql('t'))
      // A row left out of budgets is a one-off by the user's own word, not a charge that repeats.
      .andWhere('t.excluded_from_budgets = false')
      .andWhere('t.transaction_date >= :since', { since })
      .andWhere('t.counterparty_name IS NOT NULL')
      // A detected subscription is named after its merchant and shown to the
      // whole workspace, so nobody's private rows feed it.
      .andWhere(readablePrivateSql('t'), { [PRIVACY_VIEWER_PARAM]: null })
      .orderBy('t.transaction_date', 'ASC')
      .getMany();

    const groups = new Map<string, Transaction[]>();
    for (const tx of transactions) {
      const key = subscriptionVendorKey(tx.vendorNormalized ?? tx.counterpartyName);
      if (!key) continue;
      const group = groups.get(key) ?? [];
      group.push(tx);
      groups.set(key, group);
    }

    const workspace = await this.workspaceRepository.findOne({ where: { id: workspaceId } });
    const dismissedVendors = dismissedVendorsOf(workspace?.settings);
    const waiting = await vendorsWaitingInReview(this.transactionRepository, workspaceId, since);

    const detected: Subscription[] = [];
    const priceChanges: Array<{ subscription: Subscription; change: PriceChange }> = [];
    for (const [key, txs] of groups) {
      if (txs.length < 2 || waiting.has(key)) continue;

      const result = this.analyzeGroup(txs, workspace?.currency);
      if (!result) continue;

      const existing = await this.subscriptionRepository.findOne({
        where: {
          workspaceId,
          vendorName: result.vendorName as string,
          frequency: result.frequency as SubscriptionFrequency,
        },
      });

      if (existing) {
        if (existing.status !== SubscriptionStatus.CANCELLED) {
          const previousChange = existing.detectionMeta?.priceChange as
            | { current?: number }
            | undefined;
          existing.lastChargeDate = result.lastChargeDate as Date;
          // Stepped on the billing day it already has, so an upload does not
          // reset the 31st to the 28th the February charge posted on (#662).
          existing.billingDay ??= result.billingDay as number | null;
          existing.nextChargeDate = nextChargeAfter(
            result.lastChargeDate as Date,
            existing.frequency,
            existing.billingDay,
          );
          existing.detectionMeta = {
            ...(result.detectionMeta as Record<string, unknown>),
            ...(previousChange ? { priceChange: previousChange } : {}),
          };
          // The latest charges settled on a new price: record it, flag it,
          // and say what it costs over a year — the number people ask for.
          const settled = (result.detectionMeta as { settledAmount?: number | null }).settledAmount;
          const priced = typeof settled === 'number' && pricedIn(txs, existing.currency);
          const current = priced ? settled : Number(existing.amount);
          const change = describePriceChange(Number(existing.amount), current, existing.frequency);
          if (
            change &&
            existing.status === SubscriptionStatus.ACTIVE &&
            previousChange?.current !== current
          ) {
            existing.amount = current;
            existing.riskStatus = SubscriptionRiskStatus.PRICE_CHANGED;
            existing.detectionMeta = { ...existing.detectionMeta, priceChange: change };
            priceChanges.push({ subscription: existing, change });
          }
          await this.subscriptionRepository.save(existing);
        }
        continue;
      }
      if (dismissedVendors.has(key)) continue;
      // Two purchases at a shop, or a habit of eating out, repeat weekly or fortnightly without
      // being a subscription: offering a new one at that rhythm takes three charges whose
      // amounts stay within 5% of their average. One already known keeps the looser rule above.
      const meta = result.detectionMeta as { amountVariance: number };
      const frequent =
        result.frequency === SubscriptionFrequency.WEEKLY ||
        result.frequency === SubscriptionFrequency.BIWEEKLY;
      if (frequent && (txs.length < 3 || meta.amountVariance > 0.05)) continue;

      const subscription = this.subscriptionRepository.create({
        workspaceId,
        vendorName: result.vendorName as string,
        vendorRaw: result.vendorRaw as string | null,
        amount: result.amount as number,
        currency: result.currency as string,
        frequency: result.frequency as SubscriptionFrequency,
        confidence: result.confidence as number,
        lastChargeDate: result.lastChargeDate as Date,
        nextChargeDate: result.nextChargeDate as Date,
        billingDay: result.billingDay as number | null,
        categoryId: result.categoryId as string | null,
        detectionMeta: result.detectionMeta as Record<string, unknown>,
        status: SubscriptionStatus.DETECTED,
      });
      const saved = await this.subscriptionRepository.save(subscription);
      detected.push(saved);
    }

    if (detected.length > 0) {
      this.logger.log(
        `Detected ${detected.length} new subscription(s) for workspace ${workspaceId}`,
      );
      await this.notificationsService.createForWorkspaceMembers({
        workspaceId,
        type: NotificationType.SUBSCRIPTION_DETECTED,
        category: NotificationCategory.WORKSPACE_ACTIVITY,
        severity: NotificationSeverity.INFO,
        messageKey: 'subscription.detected',
        messageParams: { vendors: detected.map(s => s.vendorName).join(', ') },
        entityType: 'subscription',
        entityId: detected[0].id,
        meta: { count: detected.length, vendors: detected.map(s => s.vendorName) },
      });
    }

    for (const { subscription, change } of priceChanges) {
      const sign = change.delta > 0 ? '+' : '';
      await this.notificationsService.createForWorkspaceMembers({
        workspaceId,
        type: NotificationType.SUBSCRIPTION_PRICE_CHANGED,
        category: NotificationCategory.WORKSPACE_ACTIVITY,
        severity: NotificationSeverity.WARN,
        messageKey: 'subscription.price_changed',
        messageParams: {
          vendor: subscription.vendorName,
          previous: formatDecimal(change.previous, subscription.currency),
          current: formatDecimal(change.current, subscription.currency),
          currency: subscription.currency,
          delta: `${sign}${formatDecimal(change.delta, subscription.currency)}`,
          yearly: `${sign}${formatDecimal(change.yearlyDelta, subscription.currency)}`,
        },
        entityType: 'subscription',
        entityId: subscription.id,
        meta: { priceChange: change },
      });
    }

    return detected;
  }

  private analyzeGroup(
    txs: Transaction[],
    workspaceCurrency?: string | null,
  ): Partial<Subscription> | null {
    const amounts = txs.map(t => Math.abs(Number(t.amount)));
    const avgAmount = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    if (avgAmount === 0) return null;

    const maxVariance = Math.max(...amounts.map(a => Math.abs(a - avgAmount))) / avgAmount;
    if (maxVariance > 0.15) return null;

    const dates = txs.map(t => new Date(t.transactionDate).getTime());
    const intervals: number[] = [];
    for (let i = 1; i < dates.length; i++) {
      intervals.push((dates[i] - dates[i - 1]) / (1000 * 60 * 60 * 24));
    }
    if (intervals.length === 0) return null;

    const medianInterval = this.median(intervals);
    const frequency = this.detectFrequency(medianInterval);
    if (!frequency) return null;
    const intervalStddev = this.stddev(intervals);
    if (medianInterval > 0 && intervalStddev / medianInterval > 0.3) return null;

    const confidence = this.computeConfidence(
      txs.length,
      maxVariance,
      medianInterval > 0 ? intervalStddev / medianInterval : 1,
      !!txs[0].vendorNormalized,
    );

    const lastDate = new Date(txs[txs.length - 1].transactionDate);
    const billingDay = billingDayOfCharges(txs.map(tx => new Date(tx.transactionDate)));
    const nextChargeDate = nextChargeAfter(lastDate, frequency, billingDay);

    return {
      vendorName: txs[0].vendorNormalized ?? txs[0].counterpartyName,
      vendorRaw: txs[0].counterpartyName,
      amount: roundToScale(avgAmount, txs[0].currency),
      // A charge with no currency is in the workspace's.
      currency: currencyOrOwn(txs[0].currency, currencyCodeOrDefault(workspaceCurrency)),
      frequency,
      confidence,
      lastChargeDate: lastDate,
      nextChargeDate,
      billingDay,
      categoryId: txs[txs.length - 1].categoryId,
      detectionMeta: {
        occurrenceCount: txs.length,
        // The price the last two charges agree on; null while the latest charge stands alone.
        settledAmount: this.settledAmount(amounts, txs[0].currency),
        amountVariance: roundToScale(maxVariance),
        medianIntervalDays: Math.round(medianInterval),
        transactionIds: txs.map(t => t.id).slice(-5),
      },
    };
  }

  private settledAmount(amounts: number[], currency?: string | null): number | null {
    if (amounts.length < 2) return null;
    const last = amounts[amounts.length - 1];
    const previous = amounts[amounts.length - 2];
    return Math.abs(last - previous) <= last * 0.01 ? roundToScale(last, currency) : null;
  }

  private detectFrequency(medianDays: number): SubscriptionFrequency | null {
    if (medianDays >= 5 && medianDays <= 9) return SubscriptionFrequency.WEEKLY;
    if (medianDays >= 12 && medianDays <= 16) return SubscriptionFrequency.BIWEEKLY;
    if (medianDays >= 25 && medianDays <= 35) return SubscriptionFrequency.MONTHLY;
    if (medianDays >= 80 && medianDays <= 100) return SubscriptionFrequency.QUARTERLY;
    if (medianDays >= 170 && medianDays <= 195) return SubscriptionFrequency.SEMIANNUAL;
    if (medianDays >= 350 && medianDays <= 380) return SubscriptionFrequency.ANNUAL;
    return null;
  }

  private computeConfidence(
    count: number,
    amtVar: number,
    intVar: number,
    hasNormalized: boolean,
  ): number {
    let c = 0.5;
    if (count >= 3) c += 0.1;
    if (count >= 5) c += 0.1;
    if (amtVar < 0.05) c += 0.1;
    if (intVar < 0.15) c += 0.1;
    if (hasNormalized) c += 0.1;
    return Math.min(c, 1.0);
  }

  private median(arr: number[]): number {
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  private stddev(arr: number[]): number {
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    return Math.sqrt(arr.reduce((sum, v) => sum + (v - mean) ** 2, 0) / arr.length);
  }
}
