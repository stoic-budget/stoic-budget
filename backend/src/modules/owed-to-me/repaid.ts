import type { EntityManager } from 'typeorm';
import { currencyCodeOrDefault } from '../../common/utils/currency.util';
import { roundToCurrency } from '../../common/utils/money.util';
import { loadDayConverter } from '../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';

/** One repayment linked to an expense, as stored. */
type RepaymentRow = {
  expense_id: string;
  amount: string;
  currency: string | null;
  day: string;
};

/**
 * A linked repayment that counts nowhere pays nothing back, as it takes no
 * spending off its expense either: a suspected duplicate, or a row on a
 * statement in the trash. Only these two of the counted-transactions util's
 * checks: a repayment still waiting in Review or at the bank stays counted here. The link check still
 * holds such a row against the cost: it may count again (restored, kept in
 * Review), and two repayments then must not pay the expense back twice.
 */
const countsSomewhere = (alias: string) =>
  `${alias}.is_duplicate = false AND NOT EXISTS (SELECT 1 FROM statements trashed WHERE trashed.id = ${alias}.statement_id AND trashed.deleted_at IS NOT NULL)`;

/** What was paid back on an expense, in the expense's currency. */
export type Repaid = {
  amount: number;
  /** False when a repayment's currency had no rate that day: `amount` leaves it out. */
  complete: boolean;
};

/**
 * What the repayments linked to each expense add up to, in that expense's own
 * currency: one in another currency converts at its own day's rate (a dollar
 * repayment of a euro dinner closes as many euros as it was worth that day).
 * `expenses` maps each expense id to its currency; `adding` counts a repayment
 * not linked yet as if it were (the one being linked, held against the cost first);
 * `countedOnly` leaves out repayments that count nowhere (`countsSomewhere`).
 */
export async function repaidByExpense(
  manager: EntityManager,
  rates: ExchangeRatesService,
  workspaceId: string,
  expenses: ReadonlyMap<string, string>,
  adding?: { repaymentId: string; expenseId: string },
  countedOnly = false,
): Promise<Map<string, Repaid>> {
  const repaid = new Map<string, Repaid>(
    [...expenses.keys()].map(id => [id, { amount: 0, complete: true }]),
  );
  if (expenses.size === 0) return repaid;
  const rows: RepaymentRow[] = await manager.query(
    `SELECT CASE WHEN r.id = $3::uuid THEN $4::uuid ELSE r.reimbursement_of_id END AS expense_id,
            ABS(COALESCE(r.credit, r.amount, 0)) AS amount,
            r.currency, TO_CHAR(r.transaction_date, 'YYYY-MM-DD') AS day
       FROM transactions r
      WHERE r.workspace_id = $1
        AND (r.id = $3::uuid OR (r.reimbursement_of_id = ANY($2::uuid[])${countedOnly ? ` AND ${countsSomewhere('r')}` : ''}))`,
    [workspaceId, [...expenses.keys()], adding?.repaymentId ?? null, adding?.expenseId ?? null],
  );
  // A row with no currency of its own is in the workspace's, as every screen counts it.
  const [workspace]: { currency: string | null }[] = await manager.query(
    'SELECT currency FROM workspaces WHERE id = $1',
    [workspaceId],
  );
  const own = normalized(currencyCodeOrDefault(workspace?.currency));
  const currencyOf = (currency: string | null | undefined) => normalized(currency) || own;
  const byTarget = new Map<string, RepaymentRow[]>();
  for (const row of rows) {
    const target = currencyOf(expenses.get(row.expense_id));
    byTarget.set(target, [...(byTarget.get(target) ?? []), row]);
  }
  for (const [target, group] of byTarget) {
    const sameCurrency = group.every(row => currencyOf(row.currency) === target);
    const convert = sameCurrency
      ? null
      : await loadDayConverter(
          rates,
          target,
          group.map(row => ({ currency: currencyOf(row.currency), day: row.day })),
          workspaceId,
        );
    for (const row of group) {
      const entry = repaid.get(row.expense_id) as Repaid;
      const currency = currencyOf(row.currency);
      const value =
        currency === target || !convert
          ? Number(row.amount)
          : convert(row.amount, currency, row.day);
      if (currency !== target && convert?.missing.includes(currency)) entry.complete = false;
      entry.amount = roundToCurrency(entry.amount + value, target);
    }
  }
  return repaid;
}

const normalized = (currency: string | null | undefined): string =>
  (currency || '').trim().toUpperCase();
