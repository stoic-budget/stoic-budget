import type { Repository } from 'typeorm';
import { countedSql } from '../../common/utils/counted-transactions.util';
import type { Transaction } from '../../entities/transaction.entity';
import {
  addAmount,
  type CurrencyAmounts,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ownCurrency } from '../exchange-rates/own-currency';
import { toDateOnly } from '../wallets/wallet-ledger';
import type { CashSources } from './balance-wallet-series';

/**
 * The counted rows booked to no account, counted as an account counts its rows (`countedSql`,
 * no transfer or budget filter): a row moved from no account into one, or one leg of a transfer
 * between the two, leaves the total where it was. The rows of a bank statement are left out when
 * a statement of the same bank account (one that names its account number; a hand-entered or
 * scanned row's statement has none) that states its closing balance ends on the same day or later: that balance has them, and is counted as such (see `banksWithoutAccount`).
 */
export function unassignedRowsSql(alias: string): string {
  return `${alias}.wallet_id IS NULL AND ${countedSql(alias)} AND NOT ${coveredByClosingSql(alias)}`;
}

/** The row's statement is inside a later (or same-day) closing balance of its bank account. */
export function coveredByClosingSql(alias: string): string {
  return `EXISTS (
          SELECT 1 FROM statements s
            JOIN statements c ON c.workspace_id = s.workspace_id
             AND c.currency IS NOT DISTINCT FROM s.currency
             AND (c.id = s.id OR (s.account_number IS NOT NULL
                  AND c.bank_name IS NOT DISTINCT FROM s.bank_name
                  AND c.account_number = s.account_number))
             AND c.deleted_at IS NULL AND c.balance_end IS NOT NULL
             AND c.status IN ('parsed', 'validated', 'completed') AND c.wallet_id IS NULL
             AND COALESCE(c.statement_date_to, c.created_at::date) >= COALESCE(s.statement_date_to, s.created_at::date)
             AND NOT EXISTS (SELECT 1 FROM transactions h WHERE h.statement_id = c.id AND h.wallet_id IS NOT NULL)
           WHERE s.id = ${alias}.statement_id AND s.deleted_at IS NULL AND s.wallet_id IS NULL
             AND NOT EXISTS (SELECT 1 FROM transactions h WHERE h.statement_id = s.id AND h.wallet_id IS NOT NULL)
        )`;
}

/** What the counted rows a closing balance already contains add up to, per currency, up to `date`. */
export async function coveredRowsBalances(
  transactions: Repository<Transaction>,
  exchangeRates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  workspaceId: string,
  date: string,
): Promise<CurrencyAmounts> {
  const rows: Array<{ currency: string; net: string }> = await transactions.query(
    `SELECT t.currency, SUM(COALESCE(t.credit, 0) - COALESCE(t.debit, 0)) AS net
       FROM transactions t
      WHERE t.workspace_id = $1 AND t.wallet_id IS NULL AND ${countedSql('t')}
        AND t.transaction_date <= $2 AND ${coveredByClosingSql('t')}
      GROUP BY t.currency`,
    [workspaceId, date],
  );
  const blank = await ownCurrency(exchangeRates, workspaceId);
  const amounts: CurrencyAmounts = new Map();
  for (const row of rows) {
    addAmount(amounts, normalizeCurrencyCode(row.currency) || blank, Number(row.net) || 0);
  }
  return amounts;
}

/** What the counted rows booked to no account add, per currency (see `unassignedRowsSql`). */
export async function unassignedBalances(
  transactions: Repository<Transaction>,
  exchangeRates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  workspaceId: string,
): Promise<Array<{ currency: string; balance: string }>> {
  const rows: Array<{ currency: string; balance: string }> = await transactions.query(
    `SELECT t.currency, SUM(COALESCE(t.credit, 0) - COALESCE(t.debit, 0)) AS balance
       FROM transactions t
      WHERE t.workspace_id = $1 AND ${unassignedRowsSql('t')}
      GROUP BY t.currency`,
    [workspaceId],
  );
  const blank = await ownCurrency(exchangeRates, workspaceId);
  return rows.map(row => ({ ...row, currency: normalizeCurrencyCode(row.currency) || blank }));
}

/** What those rows add up to, per currency, to the end of each of `dates` (ascending). */
export async function unassignedRowsSeries(
  { transactions, exchangeRates }: CashSources,
  workspaceId: string,
  dates: string[],
): Promise<Map<string, CurrencyAmounts>> {
  const rows: Array<{ currency: string; date: string; net: string }> = await transactions.query(
    `SELECT t.currency, to_char(t.transaction_date, 'YYYY-MM-DD') AS date,
            SUM(COALESCE(t.credit, 0) - COALESCE(t.debit, 0)) AS net
       FROM transactions t
      WHERE t.workspace_id = $1 AND ${unassignedRowsSql('t')}
      GROUP BY t.currency, t.transaction_date
      ORDER BY t.transaction_date`,
    [workspaceId],
  );
  const blank = await ownCurrency(exchangeRates, workspaceId);
  const series = new Map<string, CurrencyAmounts>();
  const running: CurrencyAmounts = new Map();
  let index = 0;
  for (const date of dates) {
    while (index < rows.length && (toDateOnly(rows[index].date) as string) <= date) {
      addAmount(
        running,
        normalizeCurrencyCode(rows[index].currency) || blank,
        Number(rows[index].net) || 0,
      );
      index += 1;
    }
    series.set(date, new Map(running));
  }
  return series;
}
