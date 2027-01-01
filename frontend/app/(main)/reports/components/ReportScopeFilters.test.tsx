import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { categoryItem } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { ReportScopeFilters } from './ReportScopeFilters';

const appLocale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('@/app/i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/i18n')>()),
  useLocale: () => ({ locale: appLocale.current }),
}));
const apiQueryDecoded = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));

describe('ReportScopeFilters', () => {
  beforeEach(() => {
    appLocale.current = 'en';
    apiQueryDecoded.mockImplementation(({ url }: { url: string }) =>
      Promise.resolve(
        url === '/categories'
          ? [
              categoryItem({ id: 'cat-ads', name: 'Advertising', isSystem: true, source: 'system' }),
              categoryItem({ id: 'cat-mine', name: 'Studio rent', source: 'user' }),
            ]
          : [],
      ),
    );
  });

  it('lists system categories in the reader\'s language and scopes by their id', async () => {
    appLocale.current = 'ru';
    const onChange = vi.fn();
    renderWithQuery(
      <ReportScopeFilters value={{ walletIds: [], categoryIds: [] }} onChange={onChange} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Categories|Категории/ }));
    expect(await screen.findByText('Studio rent')).toBeInTheDocument();
    expect(screen.queryByText('Advertising')).toBeNull();

    fireEvent.click(screen.getByText('Реклама'));
    expect(onChange).toHaveBeenCalledWith({ walletIds: [], categoryIds: ['cat-ads'] });
  });

  it('shows the picked system category in the reader\'s language', async () => {
    appLocale.current = 'ru';
    renderWithQuery(
      <ReportScopeFilters value={{ walletIds: [], categoryIds: ['cat-ads'] }} onChange={vi.fn()} />,
    );

    expect(await screen.findByText('Реклама')).toBeInTheDocument();
  });
});
