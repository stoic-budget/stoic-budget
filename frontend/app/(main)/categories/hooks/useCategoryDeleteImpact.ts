'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchBudgets } from '@/app/(main)/budgets/hooks/useBudgetsPage';
import { useRulesList } from '@/app/components/rules/useRules';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { queryKeys } from '@/app/lib/query-keys';

export interface CategoryDeleteImpact {
  /** Budgets on the category: the database deletes them with it. */
  budgetNames: string[];
  /** Rules that file into it: they lose the category, and one left doing nothing is switched off. */
  ruleCount: number;
  /** Still finding out: the dialog must not offer Delete before it can say what goes. */
  loading: boolean;
}

/** What deleting a category takes with it, said in the dialog before it happens (#1359). */
export function useCategoryDeleteImpact(categoryId: string | null): CategoryDeleteImpact {
  const workspaceId = useWorkspaceId();
  const budgets = useQuery({
    queryKey: queryKeys.budgets(workspaceId),
    queryFn: ({ signal }) => fetchBudgets(signal),
    enabled: Boolean(categoryId && workspaceId),
  });
  const rules = useRulesList();
  if (!categoryId) return { budgetNames: [], ruleCount: 0, loading: false };
  return {
    loading: budgets.isPending || rules.isPending,
    budgetNames: (budgets.data ?? [])
      .filter(budget => budget.categoryId === categoryId)
      .map(budget => budget.name),
    ruleCount: (rules.data?.data ?? []).filter(rule => rule.result.categoryId === categoryId)
      .length,
  };
}
