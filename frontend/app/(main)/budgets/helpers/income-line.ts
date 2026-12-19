import type { BudgetItem } from '../hooks/useBudgetsPage';

/**
 * What the monthly budgets hold, in the workspace currency: the amount each can
 * spend this period (rollover included) when it is in that currency, else its
 * converted limit. Null when a budget has no workspace figure; `count` is how
 * many monthly budgets are running, so a page with none shows no line.
 */
export function monthlyBudgetTotal(
  budgets: BudgetItem[],
  workspaceCurrency: string,
): { total: number | null; count: number } {
  const monthly = budgets.filter(
    budget => budget.periodType === 'monthly' && budget.isActive !== false,
  );
  let total: number | null = 0;
  for (const budget of monthly) {
    const own = budget.currency === workspaceCurrency;
    const amount = own
      ? (budget.availableAmount ?? budget.limitAmount)
      : budget.limitAmountWorkspace;
    total = total === null || amount === undefined || amount === null ? null : total + amount;
  }
  return { total, count: monthly.length };
}
