'use client';

import type React from 'react';
import { FilterDrawerField } from '@/app/(main)/custom-tables/components/FilterDrawerField';
import { CategoriesFilterField } from '@/app/(main)/custom-tables/components/filter-picker-fields';
import { useIntlayer } from '@/app/i18n';
import { useReportScopeOptions } from '../hooks/useReportScopeOptions';

export interface ReportScope {
  walletIds: string[];
  categoryIds: string[];
}

interface ReportScopeFiltersProps {
  value: ReportScope;
  onChange: (scope: ReportScope) => void;
}

export function ReportScopeFilters({
  value,
  onChange,
}: ReportScopeFiltersProps): React.JSX.Element | null {
  const t = useIntlayer('reportsPage');
  const labels = t.labels as Record<string, { value?: string } | undefined>;
  const text = (key: string, fallback: string): string => labels[key]?.value ?? fallback;
  // The drawer's own words are the ones of the same filter in "New table".
  const drawer = useIntlayer('customTablesPage').createFromSource.filters;
  const { wallets, categories, refreshCategories } = useReportScopeOptions();

  // Nothing to scope by yet (fresh workspace) — don't show empty pickers.
  if (wallets.length === 0 && categories.length === 0) {
    return null;
  }

  return (
    <div
      className="seneca-ct__source-filters seneca-ct__field--wide"
      data-tour-id="reports-scope-filters"
    >
      {wallets.length > 0 && (
        <div className="seneca-ct__field">
          <span className="seneca-ct__label">{text('filterAccounts', 'Accounts')}</span>
          <FilterDrawerField
            multiple
            label={text('filterAccounts', 'Accounts')}
            options={wallets.map(wallet => ({ value: wallet.id, label: wallet.name }))}
            value={value.walletIds}
            onChange={walletIds => onChange({ ...value, walletIds })}
            labels={{
              any: text('filterAllAccounts', 'All accounts'),
              selected: drawer.selected.value,
              search: drawer.search.value,
              noMatches: drawer.noMatches.value,
            }}
          />
        </div>
      )}
      {categories.length > 0 && (
        <div className="seneca-ct__field">
          <span className="seneca-ct__label">{text('filterCategories', 'Categories')}</span>
          <CategoriesFilterField
            label={text('filterCategories', 'Categories')}
            value={value.categoryIds}
            categories={categories}
            onChange={categoryIds => {
              onChange({ ...value, categoryIds });
              // One created in the drawer is not in the list yet.
              if (categoryIds.some(id => !categories.some(item => item.id === id))) {
                refreshCategories();
              }
            }}
            anyLabel={text('filterAllCategories', 'All categories')}
            emptyLabel={text('filterAllCategories', 'All categories')}
            selectedLabel={drawer.selected.value}
          />
        </div>
      )}
    </div>
  );
}
