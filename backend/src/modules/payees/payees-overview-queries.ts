import type { Repository } from 'typeorm';
import { refundSql } from '../../common/utils/counted-transactions.util';
import {
  joinPaidBack,
  PAID_BACK,
  payeeColumnSql,
  payeeReadableSql,
} from '../../common/utils/repayment-payee.util';
import { PRIVACY_VIEWER_PARAM } from '../../common/utils/transaction-privacy.util';
import {
  DEFAULT_MONTH_START,
  type PayPeriodContext,
  type PeriodBounds,
  periodBounds,
  periodOf,
} from '../../contracts';
import { Payee } from '../../entities/payee.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { PayPeriodService } from '../pay-period/pay-period.service';
import {
  AMOUNT_SQL,
  countedFlows,
  monthsTo,
  NET_AMOUNT_SQL,
  onSide,
  SIDE_SQL,
  TX_DAY,
  viewerFlows,
} from './payee-flows';
import type { PayeeDayRow } from './payee-totals';

/**
 * Another member's private row (or a repayment of one): it counts, under the
 * placeholder, naming no payee. `IS NOT TRUE`, not `NOT`: with no viewer (or no
 * owner) the test is null, and every private row is then somebody else's.
 */
const HIDDEN_SQL = `${payeeReadableSql('transaction')} IS NOT TRUE`;

/** The payee a row counts under: a repayment, its expense's (`payeeColumnSql`). */
const PAYEE_ID_SQL = payeeColumnSql('transaction', 'payee_id');

/** The workspace's months the Payees page lists, and the one it shows (`range`, none for all time). */
export interface PayeesPeriod {
  range: PeriodBounds | null;
  /** The twelve month keys to the one shown, newest first. */
  keys: string[];
  context: PayPeriodContext;
}

/** `month`, or for all time the month `today` falls in, as the workspace counts months. */
export async function payeesPeriod(
  payPeriods: PayPeriodService | undefined,
  workspaceId: string,
  month: string | undefined,
  today: () => Promise<string>,
): Promise<PayeesPeriod> {
  const context = (await payPeriods?.contextFor(workspaceId)) ?? {
    monthStart: DEFAULT_MONTH_START,
  };
  const last = month ?? periodOf(context, await today());
  return {
    range: month ? periodBounds(context, month) : null,
    keys: monthsTo(new Date(`${last}-01`)),
    context,
  };
}

/**
 * The period's counted rows of one side, by payee, day and amount, as Reports
 * count them: another member's private rows too, but under no payee
 * (`hidden`), and no row of nothing (a payment of 0 is none). Money paid back
 * for an expense nets under the expense's payee, as under its category.
 */
export function overviewRows(
  transactionRepository: Repository<Transaction>,
  workspaceId: string,
  viewerMemberId: string | null,
  direction: 'income' | 'expense',
  range: PeriodBounds | null,
  search: string,
) {
  const query = joinPaidBack(countedFlows(transactionRepository, workspaceId), 'transaction')
    .setParameter(PRIVACY_VIEWER_PARAM, viewerMemberId)
    .select(`CASE WHEN ${payeeReadableSql('transaction')} THEN ${PAYEE_ID_SQL} END`, 'payeeId')
    .addSelect(HIDDEN_SQL, 'hidden')
    .addSelect('transaction.currency', 'currency')
    .addSelect(TX_DAY, 'day')
    .addSelect('COUNT(*)', 'count') // One bucket per distinct amount: each row converts and rounds on its own.
    .addSelect(NET_AMOUNT_SQL, 'amount')
    .addSelect(`COUNT(*) FILTER (WHERE NOT ${refundSql('transaction')})`, 'purchases')
    // Last seen on the payee's own rows: a repayment filed under it is not a visit there.
    .addSelect(
      `MAX(transaction.transactionDate) FILTER (WHERE ${PAID_BACK}.id IS NULL)`,
      'lastSeen',
    )
    .andWhere(onSide(direction))
    .andWhere(`${AMOUNT_SQL} > 0`);
  if (range) {
    query
      .andWhere('transaction.transactionDate >= :from', { from: range.from })
      .andWhere('transaction.transactionDate <= :to', { to: range.to });
  }
  if (search) {
    // Only payees the viewer may read: a private row's payee is not one to find.
    query
      .innerJoin(Payee, 'payee', `payee.id = ${PAYEE_ID_SQL}`)
      .andWhere(payeeReadableSql('transaction'))
      .andWhere("payee.name ILIKE :pattern ESCAPE '\\'", {
        pattern: `%${search.replace(/[\\%_]/g, char => `\\${char}`)}%`,
      });
  }
  return query.groupBy('1').addGroupBy('2').addGroupBy('3').addGroupBy('4').addGroupBy('6');
}

/**
 * One payee's counted rows the viewer may read since `first`, by month, side, day and amount, for
 * its card: counted as the list counts them, so money paid back for an expense there nets under it
 * and is not the spending of whoever paid it back.
 */
export function payeeMonthRows(
  transactionRepository: Repository<Transaction>,
  workspaceId: string,
  viewerMemberId: string | null,
  payeeId: string,
  first: string,
) {
  return joinPaidBack(
    viewerFlows(transactionRepository, workspaceId, viewerMemberId),
    'transaction',
  )
    .select(`to_char(transaction.transactionDate, 'YYYY-MM')`, 'month')
    .addSelect(SIDE_SQL, 'type')
    .addSelect('transaction.currency', 'currency')
    .addSelect(TX_DAY, 'day')
    .addSelect('COUNT(*)', 'count')
    .addSelect(NET_AMOUNT_SQL, 'amount')
    .addSelect(`COUNT(*) FILTER (WHERE NOT ${refundSql('transaction')})`, 'purchases')
    .andWhere(payeeReadableSql('transaction'))
    .andWhere(`${PAYEE_ID_SQL} = :payeeId`, { payeeId })
    .andWhere('transaction.transactionDate >= :first', { first })
    .groupBy('1')
    .addGroupBy('2')
    .addGroupBy('3')
    .addGroupBy('4')
    .addGroupBy('6');
}

/** Payments (not refunds) of one side per month key, from `from` to `to`, as `overviewRows` counts them. */
export async function paymentsPerMonth(
  transactionRepository: Repository<Transaction>,
  workspaceId: string,
  direction: 'income' | 'expense',
  period: PayeesPeriod,
  to: string,
): Promise<Map<string, number>> {
  const from = periodBounds(period.context, period.keys.at(-1) as string).from;
  const days = await countedFlows(transactionRepository, workspaceId)
    .select(`to_char(transaction.transactionDate, 'YYYY-MM-DD')`, 'day')
    .addSelect(`COUNT(*) FILTER (WHERE NOT ${refundSql('transaction')})`, 'count')
    .andWhere(onSide(direction))
    .andWhere(`${AMOUNT_SQL} > 0`)
    .andWhere('transaction.transactionDate >= :from', { from })
    .andWhere('transaction.transactionDate <= :to', { to })
    .groupBy('1')
    .getRawMany<{ day: string; count: string }>();
  return byPeriod(period.context, days);
}

/**
 * `paymentsPerMonth` from the rows of all time, which already hold every
 * payment of the twelve months: one query fewer, and Postgres compiles (JIT)
 * each of these for seconds on a large workspace.
 */
export function paymentsInRows(
  rows: PayeeDayRow[],
  period: PayeesPeriod,
  to: string,
): Map<string, number> {
  const from = periodBounds(period.context, period.keys.at(-1) as string).from;
  return byPeriod(
    period.context,
    rows
      .filter(row => row.day >= from && row.day <= to)
      .map(row => ({ day: row.day, count: row.purchases })),
  );
}

function byPeriod(
  context: PayPeriodContext,
  days: Array<{ day: string; count: string }>,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { day, count } of days) {
    const key = periodOf(context, day);
    counts.set(key, (counts.get(key) ?? 0) + Number(count));
  }
  return counts;
}
