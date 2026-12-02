// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { StatementDetailsFields } from './StatementDetailsFields';

vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/components/tags/RecordTagsField', () => ({ StatementTagsField: () => null }));
vi.mock('@/app/lib/query-fn-schema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/lib/query-fn-schema')>()),
  apiQueryDecoded: async () => [
    { id: 'wallet-eur', name: 'Everyday', currency: 'EUR', isActive: true },
    { id: 'wallet-usd', name: 'Travel', currency: 'USD', isActive: true },
  ],
}));

const renderFor = (currency: string) =>
  renderWithQuery(
    <StatementDetailsFields
      statement={{ id: 'stmt-1', currency, walletId: 'wallet-eur' }}
      onAccountChanged={async () => undefined}
    />,
  );

describe('StatementDetailsFields', () => {
  it('says when the statement is not in its account’s currency, naming both (#675)', async () => {
    renderFor('USD');
    const notice = await screen.findByTestId('statement-currency-mismatch');
    expect(notice).toHaveTextContent('This statement is in USD, but its account is in EUR.');
  });

  it('says nothing when they agree', async () => {
    renderFor('eur');
    await screen.findByRole('combobox');
    expect(screen.queryByTestId('statement-currency-mismatch')).toBeNull();
  });
});
