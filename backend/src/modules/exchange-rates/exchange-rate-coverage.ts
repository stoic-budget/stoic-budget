import type { Repository } from 'typeorm';
import { parseDay } from '../../contracts/money/day';
import type { Transaction } from '../../entities/transaction.entity';
import { localMidnight } from '../pay-period/pay-period-dates';
import type { RateQuote, RateQuoteOptions } from './exchange-rates.service';

export interface CurrencyCoverage {
  currency: string;
  rate: number | null;
  rateDate: string | null;
  stale: boolean;
  rows: number;
  /** The earliest day of a row that no rate reaches: the day a hand-entered rate must cover. */
  firstMissingDay: string | null;
}

/**
 * Currencies no transaction need carry, which totals still convert at today's rate: accounts'
 * opening balances, typed balance values, open bills, subscriptions, budgets, goals, priced
 * holdings, and USD while crypto is held (its prices come in USD). Also what a metal cost, a sale,
 * a trade or a custom table's money column is kept in: their totals stay unknown without a rate.
 */
const HELD_CURRENCIES_SQL = `
  SELECT currency FROM wallets
    WHERE workspace_id = $1 AND is_active AND initial_balance <> 0
  UNION SELECT currency FROM balance_snapshots WHERE workspace_id = $1 AND amount <> 0
  UNION SELECT currency FROM payables
    WHERE workspace_id = $1 AND deleted_at IS NULL AND status NOT IN ('paid', 'archived')
  UNION SELECT currency FROM subscriptions WHERE workspace_id = $1 AND status = 'active'
  UNION SELECT currency FROM budgets WHERE workspace_id = $1
  UNION SELECT currency FROM goals WHERE workspace_id = $1 AND deleted_at IS NULL
  UNION SELECT price_currency FROM investment_holdings WHERE workspace_id = $1 AND quantity <> 0
  UNION SELECT 'USD' FROM crypto_wallets
    WHERE workspace_id = $1 AND jsonb_array_length(COALESCE(balances, '[]'::jsonb)) > 0
  UNION SELECT cost_currency FROM investment_holdings
    WHERE workspace_id = $1 AND quantity <> 0 AND cost_total IS NOT NULL
  UNION SELECT insured_currency FROM investment_holdings
    WHERE workspace_id = $1 AND quantity <> 0 AND insured_value IS NOT NULL
  UNION SELECT proceeds_currency FROM metal_sales WHERE workspace_id = $1
  UNION SELECT cost_currency FROM metal_sales WHERE workspace_id = $1
  UNION SELECT currency FROM investment_trades WHERE workspace_id = $1
  UNION SELECT c.config->>'currency' FROM custom_table_columns c
    JOIN custom_tables t ON t.id = c.table_id
    WHERE t.workspace_id = $1 AND c.type = 'currency'
  UNION SELECT r.data->>c.key FROM custom_table_rows r
    JOIN custom_table_columns c ON c.table_id = r.table_id
    JOIN custom_tables t ON t.id = r.table_id
    WHERE t.workspace_id = $1 AND c.config->'source'->>'field' = 'currency'
      AND r.data->>c.key ~ '^[A-Za-z]{3,5}$'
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
  const rows = await transactionRepository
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
  const held: Array<{ currency: string | null }> = await transactionRepository.manager.query(
    HELD_CURRENCIES_SQL,
    [workspaceId],
  );
  const onRows = new Set(rows.map(row => normalize(row.currency)));
  // Held only: no rows, and the day its totals ask about is today.
  // An empty currency is the workspace's own, which needs no rate.
  const heldCodes = held.map(item => item.currency?.trim() ?? '');
  for (const code of new Set(heldCodes.map(code => (code ? normalize(code) : target)))) {
    if (!onRows.has(code)) rows.push({ currency: code, rows: '0', firstDay: today });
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
  return result.sort(
    (a, b) => Number(a.rate !== null) - Number(b.rate !== null) || b.rows - a.rows,
  );
}
