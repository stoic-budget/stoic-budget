import type { Repository } from 'typeorm';
import {
  netFlowAmountSql,
  onlyFlows,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { PRIVACY_VIEWER_PARAM, redactedSql } from '../../common/utils/transaction-privacy.util';
import type { SubscriptionFrequency } from '../../entities/subscription.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { occurrenceAt } from '../subscriptions/charge-calendar.util';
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
  /** Whether its own schedule says it was charged inside the history window. */
  chargedInWindow?: boolean;
}

/** What a subscription row says about when it is charged. */
export interface SubscriptionSchedule {
  frequency: SubscriptionFrequency;
  /** The day of the month it is billed on; a clamped next charge goes back to it. */
  billingDay?: number | null;
  nextChargeDate: Date | null;
  lastChargeDate: Date | null;
  createdAt: Date;
}

/**
 * Whether a subscription's schedule puts a charge inside the history window:
 * its last charge is in it, or a charge stepped back from its next one lands
 * in it on or after the day the subscription is first known (created, or its
 * last charge if earlier). A new subscription, or a yearly one not due in the
 * window, has none.
 */
export function chargedInWindow(
  schedule: SubscriptionSchedule,
  window: { since: Date; until: Date },
): boolean {
  const { since, until } = window;
  const { lastChargeDate, nextChargeDate } = schedule;
  if (lastChargeDate && lastChargeDate >= since && lastChargeDate <= until) return true;
  if (!nextChargeDate) return false;
  const known =
    lastChargeDate && lastChargeDate < schedule.createdAt ? lastChargeDate : schedule.createdAt;
  const knownDay = new Date(known.getFullYear(), known.getMonth(), known.getDate());
  for (let index = 0; ; index -= 1) {
    const date = occurrenceAt(nextChargeDate, schedule, index);
    if (date < since || date < knownDay) return false;
    if (date <= until) return true;
  }
}

const localDay = (key: string): Date => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};

/** The schedules of the given subscriptions of the workspace. */
async function readSchedules(
  repo: Repository<Transaction>,
  workspaceId: string,
  ids: string[],
): Promise<Map<string, SubscriptionSchedule>> {
  if (ids.length === 0) return new Map();
  const rows: Array<{
    id: string;
    frequency: SubscriptionFrequency;
    billingDay: number | null;
    next: string | null;
    last: string | null;
    created: string;
  }> = await repo.query(
    `SELECT id, frequency::text AS frequency, billing_day AS "billingDay",
            TO_CHAR(next_charge_date, 'YYYY-MM-DD') AS next,
            TO_CHAR(last_charge_date, 'YYYY-MM-DD') AS last,
            TO_CHAR(created_at, 'YYYY-MM-DD') AS created
       FROM subscriptions
      WHERE workspace_id = $1 AND id = ANY($2::uuid[])`,
    [workspaceId, ids],
  );
  return new Map(
    rows.map(row => [
      row.id,
      {
        frequency: row.frequency,
        billingDay: row.billingDay,
        nextChargeDate: row.next ? localDay(row.next) : null,
        lastChargeDate: row.last ? localDay(row.last) : null,
        createdAt: localDay(row.created),
      },
    ]),
  );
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
    .addSelect(`SUM(${netFlowAmountSql('t')})`, 'amount')
    .where('t.workspaceId = :workspaceId', { workspaceId });
  const rows = await onlyFlows(query, 't')
    .andWhere(spendingSideSql('t'))
    .andWhere('t.transferPairId IS NULL')
    .andWhere('t.transactionDate >= :since', { since })
    .andWhere('t.transactionDate <= :until', { until })
    .setParameters({ [PRIVACY_VIEWER_PARAM]: viewerMemberId })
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
 * their days, one subscription at a time:
 * 1. charges linked to it inside the window come out, from their party's
 *    share too, so a vendor's other spending stays;
 * 2. else, from a party of exactly its name, at most its plan's monthly cost:
 *    never more than history holds there, never a shop's other spending;
 * 3. else its plan's monthly cost, only if its schedule was charged inside
 *    the window (the payee reads unlike the vendor, or has no name). Nothing
 *    for a new one or a yearly one not due then. A yearly one paid in the
 *    window gives back a twelfth of its charge, not the whole: the cautious
 *    direction.
 * The total never goes below zero.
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
    if (!share) {
      if (subscription.chargedInWindow) taken += subscription.planMonthly;
      continue;
    }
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
  const placed = placedSubscriptions(commitments);
  const unlinked = placed.filter(
    subscription => !charges.some(charge => charge.subscriptionId === subscription.subscriptionId),
  );
  const schedules = await readSchedules(
    repo,
    workspaceId,
    unlinked.map(subscription => subscription.subscriptionId),
  );
  const window = historyWindow(today);
  for (const subscription of unlinked) {
    const schedule = schedules.get(subscription.subscriptionId);
    subscription.chargedInWindow = schedule ? chargedInWindow(schedule, window) : false;
  }
  return withoutSubscriptions(history, charges, placed);
}
