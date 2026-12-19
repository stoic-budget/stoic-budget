import type { BudgetItem } from '../hooks/useBudgetsPage';

/**
 * What the monthly budgets hold, in the workspace currency: what each can spend
 * this period (rollover included). Null when any of them is in another currency
 * (the API sends no converted limit) or its rollover is unknown for want of a
 * rate; `count` is how many monthly budgets are running, so a page with none
 * shows no line.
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
    const amount =
      budget.currency === workspaceCurrency && budget.availableAmount !== null
        ? (budget.availableAmount ?? budget.limitAmount)
        : null;
    total = total === null || amount === null ? null : total + amount;
  }
  return { total, count: monthly.length };
}
