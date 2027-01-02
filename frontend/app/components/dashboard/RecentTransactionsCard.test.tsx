// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/app/hooks/useDashboard';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { RecentTransactionsCard } from './RecentTransactionsCard';
import { SectionSpanProvider } from './section-span';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import('./__tests__/intlayer-mock');
  return {
    useIntlayer: () => autoDictionary({ uncategorized: value('Uncategorized') }),
    useLocale: () => ({ locale: 'en' }),
  };
});
vi.mock('@/app/components/item-images/ItemImageBadge', () => ({
  ItemImageBadge: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const ROW: DashboardData['recentTransactions'][number] = {
  id: 'tx-1',
  currency: 'XTS',
  description: 'ACME Store - Wireless Buds',
  amount: null,
  date: '2026-03-04',
  account: null,
  origin: 'manual',
  categoryId: null,
  categoryName: null,
  categoryColor: '',
  categoryIcon: null,
  href: null,
};

describe('RecentTransactionsCard', () => {
  it('prints a dash, with no sign, for a row without a rate', () => {
    const formatAmount = vi.fn(() => '0');
    renderWithQuery(
      <RecentTransactionsCard transactions={[ROW]} formatAmount={formatAmount} viewAllHref="/x" />,
    );

    expect(screen.getByText('—').textContent).toBe('—');
    expect(formatAmount).not.toHaveBeenCalled();
  });

  it('lists five rows at half width', () => {
    const rows = Array.from({ length: 7 }, (_, index) => ({
      ...ROW,
      id: `tx-${index}`,
      description: `Row ${index}`,
    }));
    renderWithQuery(
      <SectionSpanProvider value={6}>
        <RecentTransactionsCard transactions={rows} formatAmount={() => '0'} viewAllHref="/x" />
      </SectionSpanProvider>,
    );

    expect(screen.getAllByText(/^Row \d$/)).toHaveLength(5);
  });
});
