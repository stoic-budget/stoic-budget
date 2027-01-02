'use client';

import { useMemo } from 'react';
import { FilterChipButton } from '@/app/components/ui/filter-chip-button';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { StatementCategoryNode } from '@/app/lib/statement-categories';
import type { ManualExpenseDraft } from '@/app/lib/statement-expense-drawer';
import { useRecentManualEntries } from './hooks/useRecentManualEntries';
import { recentEntryDraft, recentEntryLabel } from './recent-entry-draft';

type Props = {
  open: boolean;
  categories: readonly StatementCategoryNode[];
  onPick: (fill: (current: ManualExpenseDraft) => ManualExpenseDraft) => void;
};

function collectIds(nodes: readonly StatementCategoryNode[], into: Set<string>): Set<string> {
  for (const node of nodes) {
    into.add(node.id);
    collectIds(node.children ?? [], into);
  }
  return into;
}

/** Up to five recent hand-made entries; a tap fills the form, Save still decides. */
export function RecentEntryChips({ open, categories, onPick }: Props) {
  const t = useIntlayer('statementsRecentEntryChips');
  const { locale } = useLocale();
  const { entries, accounts } = useRecentManualEntries(open);
  const categoryIds = useMemo(() => collectIds(categories, new Set()), [categories]);
  if (entries.length === 0) {
    return null;
  }
  return (
    <section aria-label={t.heading.value} style={{ padding: '4px 0 8px' }}>
      <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-muted)' }}>{t.heading}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {entries.map(entry => (
          <FilterChipButton
            key={`${entry.merchant}|${entry.amount}|${entry.currency}|${entry.categoryId}|${entry.walletId}`}
            // The goal a form was opened for stays: only what was bought is refilled.
            onClick={() =>
              onPick(current => ({
                ...recentEntryDraft(entry, categoryIds, accounts),
                goalId: current.goalId,
              }))
            }
          >
            {recentEntryLabel(entry, accounts, locale)}
          </FilterChipButton>
        ))}
      </div>
    </section>
  );
}
