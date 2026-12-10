export type CurrencySum = { currency: string; amount: number };

type Row = { currency?: string | null; credit?: unknown; debit?: unknown };

/**
 * One sum per currency, never a sum across them: there is no rate to add them with. A row that
 * names no currency belongs to the one the other rows name.
 */
export function sumByCurrency<T extends { currency?: string | null }>(
  rows: readonly T[],
  amountOf: (row: T) => number,
): CurrencySum[] {
  const fallback = rows.find(row => row.currency)?.currency ?? '';
  const sums = new Map<string, number>();
  for (const row of rows) {
    const currency = row.currency || fallback;
    sums.set(currency, (sums.get(currency) ?? 0) + (amountOf(row) || 0));
  }
  return [...sums]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/** A statement's money in and out; `income`/`expense` mean nothing while `mixed`. */
export function rowTotals(rows: readonly Row[]): {
  mixed: boolean;
  income: number;
  expense: number;
  incomes: CurrencySum[];
  expenses: CurrencySum[];
} {
  const incomes = sumByCurrency(rows, row => Number(row.credit));
  const expenses = sumByCurrency(rows, row => Number(row.debit));
  const only = (sums: CurrencySum[]) => Math.max(0, sums[0]?.amount ?? 0);
  return {
    mixed: expenses.length > 1,
    income: only(incomes),
    expense: only(expenses),
    incomes,
    expenses,
  };
}

/** Each sum with its sign, in its own currency's digits; with its code once there is a second one. */
export function signedSums(
  sums: readonly CurrencySum[],
  format: (amount: number, currency?: string | null) => string,
): string[] {
  return sums.map(({ currency, amount }) => {
    const value = `${amount < 0 ? '−' : '+'}${format(Math.abs(amount), currency || null)}`;
    return sums.length > 1 ? `${value} ${currency}` : value;
  });
}
