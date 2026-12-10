/** One budget period's room, in the budget's currency; days are YYYY-MM-DD. */
export interface WithinLimitPeriod {
  start: string;
  end: string;
  /** What is left to spend when the rows begin: available minus what the period already spent. */
  /** Null when it cannot be told: an earlier row or limit had no rate. */
  remaining: number | null;
  /** Currencies behind an unknown `remaining`. */
  missing?: string[];
}

export interface WithinLimitBudget {
  id: string;
  categoryId: string;
  /** The category and every category under it. */
  categoryIds: string[];
  periods: WithinLimitPeriod[];
}

export interface WithinLimitRow {
  transactionId: string;
  date: string;
  categoryId: string;
  currency: string;
  /** Positive, in the row's own currency. */
  amount: number;
  /** The amount in each budget's currency; null when there is no rate for the row's day. */
  inBudgetCurrency: ReadonlyMap<string, number | null>;
  /** Currencies with no rate behind a null in `inBudgetCurrency`. */
  missing?: string[];
}

export interface WithinLimitAmount {
  transactionId: string;
  date: string;
  currency: string;
  /** The part of the row a budget still had room for, in the row's own currency; null if unknown. */
  amount: number | null;
  /** Currencies behind an unknown `amount`. */
  missing?: string[];
}

/**
 * The part of each expense row that fell within a budget's limit, rows taken in the order given
 * (by day). A row is judged by the budgets on its nearest budgeted category, so a Groceries
 * budget governs a grocery row even when Food has one too; it still uses up the room of every
 * budget that counts it, as the budgets page counts it against the parent as well. Past the
 * limit, or with no budget, a row is not within any limit. A row with no rate to a budget's
 * currency has no figure, and neither has what comes after it in that period's room.
 */
export function allocateWithinLimit(
  budgets: WithinLimitBudget[],
  rows: WithinLimitRow[],
  parentOf: ReadonlyMap<string, string | null>,
): WithinLimitAmount[] {
  const room = new Map(
    budgets.map(budget => [
      budget,
      budget.periods.map(p => ({ left: p.remaining, missing: p.missing ?? [] })),
    ]),
  );
  const result: WithinLimitAmount[] = [];

  for (const row of rows) {
    const covering = budgets.flatMap(budget => {
      const index = budget.periods.findIndex(p => p.start <= row.date && row.date <= p.end);
      return index >= 0 && budget.categoryIds.includes(row.categoryId) ? [{ budget, index }] : [];
    });
    if (covering.length === 0) {
      continue;
    }

    const judges = nearest(covering, row.categoryId, parentOf);
    const shares = judges.map(({ budget, index }) =>
      shareWithin(row.inBudgetCurrency.get(budget.id), row.amount, room.get(budget)?.[index]?.left),
    );
    // A whole share anywhere settles it; otherwise one unknown judge leaves the row unknown.
    const share = shares.includes(1)
      ? 1
      : shares.includes(null)
        ? null
        : Math.max(0, ...(shares as number[]));
    const missing = [
      ...new Set([
        ...(row.missing ?? []),
        ...judges.flatMap(({ budget, index }) => room.get(budget)?.[index]?.missing ?? []),
      ]),
    ];

    for (const { budget, index } of covering) {
      const amount = row.inBudgetCurrency.get(budget.id);
      const slot = room.get(budget)?.[index];
      if (!slot) continue;
      if (amount != null) {
        if (slot.left !== null) slot.left -= amount;
      } else if (slot.left === null || slot.left > 0 || row.amount < 0) {
        slot.left = null;
        slot.missing = [...new Set([...slot.missing, ...(row.missing ?? [])])];
      }
    }

    if (share === null || share > 0) {
      result.push({
        transactionId: row.transactionId,
        date: row.date,
        currency: row.currency,
        amount: share === null ? null : share * row.amount,
        ...(share === null ? { missing } : {}),
      });
    }
  }
  return result;
}

/** How much of a row (0 to 1) fits in what a budget has left; null when that cannot be told. */
function shareWithin(
  amount: number | null | undefined,
  own: number,
  left: number | null | undefined,
): number | null {
  // Nothing left takes nothing, whatever the row is worth.
  if (own <= 0 || (left != null && left <= 0)) return 0;
  if (amount == null || left == null) return null;
  return amount <= 0 ? 0 : Math.min(1, left / amount);
}

/** The covering budgets on the category closest to the row's, walking up the tree. */
function nearest<T extends { budget: WithinLimitBudget }>(
  covering: T[],
  categoryId: string,
  parentOf: ReadonlyMap<string, string | null>,
): T[] {
  let current: string | null | undefined = categoryId;
  // Bounded like the budgets' own subtree walk: a deeper tree is a mistake.
  for (let depth = 0; current && depth < 6; depth++) {
    const here = covering.filter(entry => entry.budget.categoryId === current);
    if (here.length > 0) {
      return here;
    }
    current = parentOf.get(current);
  }
  return covering;
}
