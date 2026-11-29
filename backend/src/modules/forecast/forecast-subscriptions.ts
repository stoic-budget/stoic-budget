import type { Repository } from 'typeorm';
import { onlyFlows } from '../../common/utils/counted-transactions.util';
import { PRIVACY_VIEWER_PARAM, redactedSql } from '../../common/utils/transaction-privacy.util';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import type { AveragedParty } from './forecast.engine';
import { partyKey } from './forecast-parties';

export const HISTORY_MONTHS = 3;

/** The full months the averages are read from: the three before this one. */
export function historyWindow(today: Date): { since: Date; until: Date } {
  return {
    since: new Date(today.getFullYear(), today.getMonth() - HISTORY_MONTHS, 1),
    until: new Date(today.getFullYear(), today.getMonth(), 0),
  };
}

/** What one subscription's linked charges took from one party in the history window. */
export interface SubscriptionCharge {
  subscriptionId: string;
  party: string;
  /** Total over the window, workspace currency. */
  amount: number;
}

/** A subscription the forecast places on its days. */
export interface PlacedSubscription {
  subscriptionId: string;
  vendor: string;
  /** Its dated charges over the next year ÷ 12, workspace currency. */
  planMonthly: number;
}

/** The subscriptions among the commitments (read a year ahead), each with a year of charges ÷ 12. */
export function placedSubscriptions(
  commitments: Array<{ source: string; sourceId: string; label: string; amount: number }>,
): PlacedSubscription[] {
  const placed = new Map<string, PlacedSubscription>();
  for (const item of commitments) {
    if (item.source !== 'subscription') continue;
    const subscription = placed.get(item.sourceId) ?? {
      subscriptionId: item.sourceId,
      vendor: item.label,
      planMonthly: 0,
    };
    subscription.planMonthly += item.amount / 12;
    placed.set(item.sourceId, subscription);
  }
  return [...placed.values()];
}

/**
 * The rows linked to a subscription as its charges, read with the same rules
 * and the same conversion as the history average, so what comes out of the
 * average is exactly what went into it.
 */
export async function subscriptionChargesInHistory(
  repo: Repository<Transaction>,
  workspaceId: string,
  today: Date,
  viewerMemberId: string | null,
  convert: (amount: number, from: string) => Promise<number>,
): Promise<SubscriptionCharge[]> {
  const { since, until } = historyWindow(today);
  const party = redactedSql('t', 't.counterparty_name');
  const query = repo
    .createQueryBuilder('t')
    .innerJoin(
      'subscription_charges',
      'c',
      'c.transaction_id = t.id AND c.workspace_id = t.workspaceId',
    )
    .select('c.subscription_id', 'subscriptionId')
    .addSelect('t.currency', 'currency')
    .addSelect(party, 'party')
    .addSelect('COALESCE(SUM(t.debit), 0)', 'amount')
    .where('t.workspaceId = :workspaceId', { workspaceId });
  const rows = await onlyFlows(query, 't')
    .andWhere('t.transactionType = :expense')
    .andWhere('t.transferPairId IS NULL')
    .andWhere('t.transactionDate >= :since', { since })
    .andWhere('t.transactionDate <= :until', { until })
    .setParameters({ expense: TransactionType.EXPENSE, [PRIVACY_VIEWER_PARAM]: viewerMemberId })
    .groupBy('c.subscription_id')
    .addGroupBy('t.currency')
    .addGroupBy(party)
    .getRawMany<{
      subscriptionId: string;
      currency: string;
      party: string | null;
      amount: string;
    }>();
  const charges: SubscriptionCharge[] = [];
  for (const row of rows) {
    charges.push({
      subscriptionId: row.subscriptionId,
      party: (row.party ?? '').trim(),
      amount: await convert(Number.parseFloat(row.amount), row.currency),
    });
  }
  return charges;
}

/**
 * Everyday spending without the subscriptions the forecast already places on
 * their days. A subscription with charges linked in the window gives back
 * exactly those, from its party's share too, so a vendor's other spending
 * stays. One without gives back at most its plan's monthly cost from a party
 * of exactly its name: never more than history holds there, never a shop's
 * whole spending, and nothing for a subscription history has not seen.
 */
export function withoutSubscriptions(
  history: { monthlyExpense: number; monthsObserved: number; expenseByParty: AveragedParty[] },
  charges: SubscriptionCharge[],
  placed: PlacedSubscription[],
): { everydayMonthly: number; expenseParties: AveragedParty[] } {
  const shares = new Map<string, AveragedParty>();
  for (const party of history.expenseByParty) {
    const key = partyKey(party.party);
    const same = shares.get(key);
    if (same) same.monthly += party.monthly;
    else shares.set(key, { ...party });
  }
  let taken = 0;
  for (const subscription of placed) {
    const linked = charges.filter(charge => charge.subscriptionId === subscription.subscriptionId);
    if (linked.length > 0) {
      for (const charge of linked) {
        const monthly = charge.amount / history.monthsObserved;
        taken += monthly;
        const share = shares.get(partyKey(charge.party));
        if (share) share.monthly -= monthly;
      }
      continue;
    }
    const share = shares.get(partyKey(subscription.vendor));
    if (!share) continue;
    const monthly = Math.min(Math.max(0, share.monthly), subscription.planMonthly);
    taken += monthly;
    share.monthly -= monthly;
  }
  return {
    everydayMonthly: Math.max(0, history.monthlyExpense - taken),
    expenseParties: [...shares.values()].filter(party => party.monthly > 0.005),
  };
}

/** Everyday spending and its parties without the subscriptions among the commitments. */
export async function everydayWithoutSubscriptions(
  repo: Repository<Transaction>,
  read: {
    workspaceId: string;
    today: Date;
    viewerMemberId: string | null;
    convert: (amount: number, from: string) => Promise<number>;
  },
  history: { monthlyExpense: number; monthsObserved: number; expenseByParty: AveragedParty[] },
  commitments: Parameters<typeof placedSubscriptions>[0],
): Promise<{ everydayMonthly: number; expenseParties: AveragedParty[] }> {
  const { workspaceId, today, viewerMemberId, convert } = read;
  const charges = await subscriptionChargesInHistory(
    repo,
    workspaceId,
    today,
    viewerMemberId,
    convert,
  );
  return withoutSubscriptions(history, charges, placedSubscriptions(commitments));
}
