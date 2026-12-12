// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TopCategoriesDrillDown } from '@/app/(main)/statements/components/top-categories/components/TopCategoriesDrillDown';
import { TopSpendersDrillDown } from './TopSpendersDrillDown';

vi.mock('@/app/(main)/statements/components/analytics/AnalyticsSourceBadge', () => ({
  AnalyticsSourceBadge: () => <span>source-badge</span>,
}));
vi.mock('@/app/lib/use-category-name', () => ({ useCategoryName: () => (name: string) => name }));

const shared = {
  drillDownRecords: [],
  onClose: () => {},
  currency: 'EUR',
  sourceLabels: { sourceBank: 'Bank', sourceCrypto: 'Crypto', sourceReceipt: 'Receipt', sourceManual: 'Manual' },
  labels: {
    drillDown: 'Drill-down',
    manualRows: 'Entered by hand',
    close: 'Close',
    noOperations: 'No operations',
    lastOperation: 'Last operation',
    source: 'Source',
    workspace: 'Workspace',
    amount: 'Amount',
  },
};
const row = { id: 'row-1', sourceType: 'statement', sourceChannel: 'bank', flowType: 'spend', count: 1, total: 5, average: 5, lastDate: '2026-03-16', currency: 'EUR' } as const;

describe.each([
  ['spenders', (loading: boolean) => <TopSpendersDrillDown {...shared} loading={loading} selectedRow={{ ...row, company: 'ACME Store' }} />],
  ['categories', (loading: boolean) => <TopCategoriesDrillDown {...shared} loading={loading} selectedRow={{ ...row, category: 'Groceries' } as never} />],
])('the %s drill-down', (_name, view) => {
  it('is busy, not empty, while its operations load', () => {
    render(view(true));

    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('No operations')).toBeNull();
  });

  it('says there are no operations once they loaded empty', () => {
    render(view(false));

    expect(screen.getByText('No operations')).toBeTruthy();
  });
});
