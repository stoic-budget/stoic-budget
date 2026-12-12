import type { Repository } from 'typeorm';
import { parseDay } from '../../contracts/money/day';
import type { Transaction } from '../../entities/transaction.entity';
import { localMidnight } from '../pay-period/pay-period-dates';
import { neededPairs } from './exchange-rate-pairs';
import type { RateQuote, RateQuoteOptions } from './exchange-rates.service';

export interface CurrencyCoverage {
  currency: string;
  /** The currency a figure needs this one in; absent when that is the workspace currency. */
  to?: string;
  rate: number | null;
  rateDate: string | null;
  stale: boolean;
  rows: number;
  /** The earliest day of a row that no rate reaches: the day a hand-entered rate must cover. */
  firstMissingDay: string | null;
}

/**
 * Currencies no transaction need carry, which totals still convert: accounts' opening balances,
 * typed balance values, open bills, subscriptions, budgets, goals, priced holdings, and USD while
 * crypto is held (its prices come in USD). Also what a metal cost, a sale, a trade or a custom
 * table's money column is kept in: their totals stay unknown without a rate. Each with the
 * earliest day one of them is dated: a rate for that day reaches every figure that needs it.
 */
const HELD_CURRENCIES_SQL = `
  SELECT currency, to_char(MIN(day), 'YYYY-MM-DD') AS "day" FROM (
    SELECT item->>'currency' AS currency, (item->>'day')::date AS day FROM crypto_wallets,
      jsonb_array_elements(awaiting_rate) AS item WHERE workspace_id = $1
    UNION ALL
    SELECT currency, created_at::date AS day FROM wallets
      WHERE workspace_id = $1 AND is_active AND initial_balance <> 0
    UNION ALL SELECT currency, snapshot_date::date FROM balance_snapshots
      WHERE workspace_id = $1 AND amount <> 0
    UNION ALL SELECT currency, LEAST(due_date, created_at)::date FROM payables
      WHERE workspace_id = $1 AND deleted_at IS NULL AND status NOT IN ('paid', 'archived')
    UNION ALL SELECT currency, LEAST(last_charge_date, next_charge_date, created_at)::date
      FROM subscriptions WHERE workspace_id = $1 AND status = 'active'
    UNION ALL SELECT currency, LEAST(starts_on, current_period_start, created_at)::date
      FROM budgets WHERE workspace_id = $1
    UNION ALL SELECT currency, created_at::date FROM goals
      WHERE workspace_id = $1 AND deleted_at IS NULL
    UNION ALL SELECT price_currency, created_at::date FROM investment_holdings
      WHERE workspace_id = $1 AND quantity <> 0
    UNION ALL SELECT 'USD', created_at::date FROM crypto_wallets
      WHERE workspace_id = $1 AND jsonb_array_length(COALESCE(balances, '[]'::jsonb)) > 0
    UNION ALL SELECT cost_currency, LEAST(acquired_on, created_at)::date FROM investment_holdings
      WHERE workspace_id = $1 AND quantity <> 0 AND cost_total IS NOT NULL
    UNION ALL SELECT insured_currency, created_at::date FROM investment_holdings
      WHERE workspace_id = $1 AND quantity <> 0 AND insured_value IS NOT NULL
    UNION ALL SELECT proceeds_currency, sold_on::date FROM metal_sales WHERE workspace_id = $1
    UNION ALL SELECT cost_currency, LEAST(acquired_on, sold_on)::date FROM metal_sales
      WHERE workspace_id = $1
    UNION ALL SELECT currency, LEAST(trade_date, acquired_on)::date FROM investment_trades
      WHERE workspace_id = $1
    UNION ALL SELECT c.config->>'currency', c.created_at::date FROM custom_table_columns c
      JOIN custom_tables t ON t.id = c.table_id
      WHERE t.workspace_id = $1 AND c.type = 'currency'
    UNION ALL SELECT r.data->>c.key, r.created_at::date FROM custom_table_rows r
      JOIN custom_table_columns c ON c.table_id = r.table_id
      JOIN custom_tables t ON t.id = r.table_id
      WHERE t.workspace_id = $1 AND c.config->'source'->>'field' = 'currency'
        AND r.data->>c.key ~ '^[A-Za-z]{3,5}$'
  ) held GROUP BY currency
`;

/**
 * Every currency the workspace's rows and holdings carry, with whether a rate to the
 * workspace currency exists. Totals that include a currency with none stay unknown.
 */
export async function currencyCoverage(
  transactionRepository: Repository<Transaction>,
  rates: {
    getRateQuote(
      from: string,
      to: string,
      date: Date,
      options: RateQuoteOptions,
    ): Promise<RateQuote | null>;
  },
  input: {
    workspaceId: string;
    target: string;
    sinceDays: number;
    /** The workspace's own day, `YYYY-MM-DD`. */
    today: string;
    normalize: (code: string) => string;
  },
): Promise<CurrencyCoverage[]> {
  const { workspaceId, target, sinceDays, normalize, today } = input;
  const since = localMidnight(today);
  since.setDate(since.getDate() - sinceDays);
  const counted = await transactionRepository
    .createQueryBuilder('t')
    .select('UPPER(t.currency)', 'currency')
    .addSelect('COUNT(*) FILTER (WHERE t.transactionDate >= :since)', 'rows')
    // Over all time: figures reach further back than the rows counted here.
    .addSelect(`to_char(MIN(t.transactionDate), 'YYYY-MM-DD')`, 'firstDay')
    .setParameter('since', since)
    .where('t.workspaceId = :workspaceId', { workspaceId })
    .andWhere('t.currency IS NOT NULL')
    .groupBy('UPPER(t.currency)')
    .getRawMany<{ currency: string; rows: string; firstDay: string }>();
  // A row with no code is in the workspace currency, which needs no rate.
  const rows: typeof counted = [];
  for (const row of counted) {
    const currency = row.currency?.trim() ? row.currency : target;
    const same = rows.find(item => item.currency === currency);
    if (!same) {
      rows.push({ ...row, currency });
      continue;
    }
    same.rows = String(Number(same.rows) + Number(row.rows));
    if (row.firstDay < same.firstDay) same.firstDay = row.firstDay;
  }
  const held: Array<{ currency: string | null; day: string | null }> =
    await transactionRepository.manager.query(HELD_CURRENCIES_SQL, [workspaceId]);
  const byCode = new Map(rows.map(row => [normalize(row.currency), row]));
  for (const item of held) {
    // An empty currency is the workspace's own, which needs no rate.
    const code = item.currency?.trim() ? normalize(item.currency.trim()) : target;
    // The database's calendar can be a day ahead of the workspace's, and a rate dated tomorrow
    // never reaches today.
    const day = item.day && item.day < today ? item.day : today;
    const known = byCode.get(code);
    if (!known) {
      const row = { currency: code, rows: '0', firstDay: day, held: true };
      byCode.set(code, row);
      rows.push(row);
    } else if (day < known.firstDay) {
      known.firstDay = day;
    }
  }
  const onRows = new Set(rows.filter(row => !('held' in row)).map(row => normalize(row.currency)));
  const pairs = await neededPairs(
    (sql, parameters) => transactionRepository.manager.query(sql, parameters),
    workspaceId,
    rows.map(row => ({ currency: normalize(row.currency), firstDay: row.firstDay })),
    target,
    normalize,
  );
  const dayOf = (day: string | null) => (day && day < today ? day : today);
  // A pair into the workspace currency whose source no row carries (a paid invoice's).
  for (const pair of pairs.filter(item => item.to === target && !byCode.has(item.from))) {
    const row = { currency: pair.from, rows: '0', firstDay: dayOf(pair.day), held: true };
    byCode.set(pair.from, row);
    rows.push(row);
  }
  const result: CurrencyCoverage[] = [];
  for (const row of rows) {
    const currency = normalize(row.currency);
    if (currency === target) {
      continue;
    }
    const quoteOn = (day: string) =>
      rates.getRateQuote(currency, target, parseDay(day), { workspaceId });
    const quote = await quoteOn(today);
    // A rate reaches every later day, so the first row's day is the only one to ask about.
    const firstMissingDay = (await quoteOn(row.firstDay)) ? null : row.firstDay;
    // A past currency with every rate is left off the list; a held one stays on it.
    if (Number(row.rows) === 0 && firstMissingDay === null && onRows.has(currency)) continue;
    result.push({
      currency,
      rate: quote?.rate ?? null,
      rateDate: quote?.rateDate ?? null,
      stale: quote?.stale ?? false,
      rows: Number(row.rows),
      firstMissingDay,
    });
  }
  // A pair into another currency is listed while no rate reaches its first day.
  for (const pair of pairs.filter(item => item.to !== target)) {
    const firstDay = dayOf(pair.day);
    const quoteOn = (day: string) =>
      rates.getRateQuote(pair.from, pair.to, parseDay(day), { workspaceId });
    if (await quoteOn(firstDay)) continue;
    const quote = await quoteOn(today);
    result.push({
      currency: pair.from,
      to: pair.to,
      rate: quote?.rate ?? null,
      rateDate: quote?.rateDate ?? null,
      stale: quote?.stale ?? false,
      rows: 0,
      firstMissingDay: firstDay,
    });
  }
  return result.sort(
    (a, b) => Number(a.rate !== null) - Number(b.rate !== null) || b.rows - a.rows,
  );
}
