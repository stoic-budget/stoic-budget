import { roundToCurrency } from '../../common/utils/money.util';
import type { OwedItem } from '../../contracts';
import { TransactionType } from '../../entities/transaction.entity';

/** A debt older than this offers "Write off". */
export const WRITE_OFF_AFTER_DAYS = 90;

const DAY_MS = 86_400_000;

export type OwedRow = {
  transaction_id: string;
  person_name: string;
  amount: string;
  written_off_at: Date | null;
  transaction_date: Date | string;
  counterparty_name: string;
  currency: string;
  /** What the expense costs now: an edit, a split or a bank update may have lowered it since. */
  debit: string | null;
  transaction_type: string;
  repaid: string;
};

/**
 * What can be owed for the expense: the amount asked, held to what the expense
 * costs now (#1810), so a debt is never more than its expense and a repayment of
 * the new cost closes it. The amount asked stays stored: the cost going back up
 * gives it back. Nothing on a free expense or a row that is no longer an expense.
 */
export function heldAmount(
  row: Pick<OwedRow, 'amount' | 'debit' | 'transaction_type' | 'currency'>,
): number {
  if (row.transaction_type !== TransactionType.EXPENSE) return 0;
  const cost = roundToCurrency(Number(row.debit ?? 0), row.currency);
  return Math.max(0, Math.min(Number(row.amount), cost));
}

/** One debt as people see it: what is still open after the repayments linked to the expense. */
export function toOwedItem(row: OwedRow, now: Date): OwedItem {
  const amount = heldAmount(row);
  const currency = (row.currency || '').trim().toUpperCase();
  const open = Math.max(0, roundToCurrency(amount - Number(row.repaid), currency));
  const date = new Date(row.transaction_date).toISOString().slice(0, 10);
  const ageDays = Math.max(
    0,
    Math.floor((now.getTime() - new Date(`${date}T00:00:00Z`).getTime()) / DAY_MS),
  );
  const writtenOff = row.written_off_at !== null;
  return {
    transactionId: row.transaction_id,
    person: row.person_name,
    date,
    payee: row.counterparty_name,
    currency,
    amount,
    open,
    ageDays,
    writtenOff,
    canWriteOff: open > 0 && !writtenOff && ageDays >= WRITE_OFF_AFTER_DAYS,
  };
}

/** Open debts per person and currency, the person with the oldest debt first. */
export function groupByPerson(items: readonly OwedItem[]) {
  const groups = new Map<string, { person: string; currency: string; items: OwedItem[] }>();
  for (const item of items) {
    const key = `${item.person.trim().toLowerCase()}|${item.currency}`;
    const group = groups.get(key) ?? { person: item.person, currency: item.currency, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].map(group => ({
    ...group,
    open: roundToCurrency(
      group.items.reduce((sum, item) => sum + item.open, 0),
      group.currency,
    ),
  }));
}
