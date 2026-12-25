import { countedSql } from '../../common/utils/counted-transactions.util';
import { TransferPairKind } from '../../entities';
import { DEBT_WALLET_TYPES } from '../../entities/wallet.entity';
import { CASH_ACCOUNT_CODE, DEBTS_ACCOUNT_CODE } from '../balance/balance.service';
import type { CashSources } from '../balance/balance-wallet-series';
import { unassignedRowsSql } from '../balance/unassigned-rows';
import {
  addAmount,
  CurrencyConverter,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { InvestmentFlowsService } from '../investments/investment-flows.service';
import { toNumber } from './net-worth-math';

/** Per investment line id, per currency: what was paid into it over the window. */
export async function paidInBetween(
  flows: InvestmentFlowsService | undefined,
  workspaceId: string,
  from: string,
  to: string,
): Promise<Map<string, Map<string, number>>> {
  return flows ? flows.contributionsBetween(workspaceId, from, to) : new Map();
}

/** Per balance line code, per currency: what balance adjustments did to the line over a window. */
export type LineAdjustments = Map<string, Map<string, number>>;

/**
 * What the balance adjustments dated in (`from`, `to`] did to the cash line and
 * to the debts line, each read the way the line reads its rows:
 * - booked to an account the lines walk (active, counted in net worth): in the
 *   account's currency, converted at the rate of the row's own day as the
 *   balance walk converts it (an account whose currency changed holds its old
 *   rows in the new one); cards and loans on the debts line, where an
 *   adjustment that adds money lowers what is owed, every other on cash;
 * - left without an account (its account deleted): on cash in its own
 *   currency, as `unassignedRowsSql` counts it there.
 *
 * An adjustment makes a balance match the bank's. It is not money that came in
 * or went out, so the change split names it apart instead of calling it money.
 */
export async function adjustedIn(
  sources: CashSources,
  workspaceId: string,
  from: string,
  to: string,
): Promise<LineAdjustments> {
  const rows: AdjustmentRow[] = await sources.transactions.query(
    `SELECT w.type::text = ANY($4::text[]) AS debt, w.currency AS "accountCurrency", t.currency,
            to_char(t.transaction_date, 'YYYY-MM-DD') AS date,
            SUM(COALESCE(t.credit, 0) - COALESCE(t.debit, 0)) AS net
       FROM transactions t
       LEFT JOIN wallets w ON w.id = t.wallet_id AND w.workspace_id = t.workspace_id
      WHERE t.workspace_id = $1 AND t.transfer_pair_kind = $5
        AND t.transaction_date > $2 AND t.transaction_date <= $3
        AND ((w.is_active = true AND w.include_in_net_worth = true AND ${countedSql('t')})
          OR (${unassignedRowsSql('t')}))
      GROUP BY 1, 2, 3, 4`,
    [workspaceId, from, to, [...DEBT_WALLET_TYPES], TransferPairKind.ADJUSTMENT],
  );
  const converted = await inAccountCurrency(sources.exchangeRates, workspaceId, rows);

  const lines: LineAdjustments = new Map();
  for (const { debt, currency, amount } of converted) {
    const code = debt ? DEBTS_ACCOUNT_CODE : CASH_ACCOUNT_CODE;
    const amounts = lines.get(code) ?? new Map<string, number>();
    lines.set(code, amounts);
    addAmount(amounts, currency, debt ? -amount : amount);
  }
  return lines;
}

type AdjustmentRow = {
  debt: boolean | null;
  accountCurrency: string | null;
  currency: string;
  date: string;
  net: string;
};

/**
 * Each row in its account's currency at the rate of its day; one without a
 * rate is left out, as the balance walk leaves it out. A row without an account
 * keeps its own currency.
 */
async function inAccountCurrency(
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  rows: AdjustmentRow[],
): Promise<Array<{ debt: boolean; currency: string; amount: number }>> {
  const parsed = rows.map(row => ({
    debt: row.debt === true,
    target: normalizeCurrencyCode(row.accountCurrency ?? row.currency),
    currency: normalizeCurrencyCode(row.currency),
    date: row.date,
    amount: toNumber(row.net),
  }));
  const converters = new Map<string, CurrencyConverter>();
  for (const target of new Set(parsed.map(row => row.target))) {
    const needed = parsed.filter(row => row.target === target && row.currency !== target);
    converters.set(
      target,
      await CurrencyConverter.load(exchangeRates, target, needed, workspaceId),
    );
  }
  return parsed.map(row => ({
    debt: row.debt,
    currency: row.target,
    amount: converters.get(row.target)?.convert(row.amount, row.currency, row.date) ?? 0,
  }));
}
