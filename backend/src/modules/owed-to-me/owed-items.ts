import { roundToCurrency } from '../../common/utils/money.util';
import type { OwedItem } from '../../contracts';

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
  repaid: string;
};

/** One debt as people see it: what is still open after the repayments linked to the expense. */
export function toOwedItem(row: OwedRow, now: Date): OwedItem {
  const amount = Number(row.amount);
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
