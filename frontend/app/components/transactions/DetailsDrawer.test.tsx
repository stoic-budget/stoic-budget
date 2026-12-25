// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import DetailsDrawer from './DetailsDrawer';
import type { Transaction } from './types';

vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ showConverted: false, workspaceCurrency: 'EUR' }),
}));

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn() }));
const household = vi.hoisted(() => ({
  members: [] as Array<{ memberId: string; label: string; isSelf: boolean }>,
}));

vi.mock('@/app/lib/api', () => ({ default: api, apiBaseUrl: '/api/v1' }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/contexts/WorkspaceContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/contexts/WorkspaceContext')>()),
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary(), useLocale: () => ({ locale: 'en' }) };
});
vi.mock('next/link', () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/app/components/notes/NotesPanel', () => ({ NotesPanel: () => <div>notes panel</div> }));
vi.mock('@/app/components/payees/useOfferPayeeQueue', () => ({ useOfferPayeeQueue: () => vi.fn() }));
vi.mock('./hooks/useWorkspaceMembers', () => ({ useWorkspaceMembers: () => household.members }));
vi.mock('@/app/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));
vi.mock('./TransactionHistoryTab', () => ({
  TransactionHistoryTab: ({ transactionId }: { transactionId: string }) => (
    <div>history of {transactionId}</div>
  ),
}));

function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    transactionDate: '2026-10-12',
    counterpartyName: 'Blue Bottle Coffee',
    paymentPurpose: 'Card payment',
    debit: 12.5,
    credit: 0,
    amount: -12.5,
    transactionType: 'expense',
    currency: 'USD',
    isVerified: false,
    ...overrides,
  };
}

const SOURCE = { href: '/statements/st-1/edit', name: 'october.pdf', account: 'Chase · ••••1234' };

function renderDrawer(tx: Transaction, onChanged = vi.fn()) {
  renderWithQuery(
    <DetailsDrawer
      open
      transaction={tx}
      categories={[]}
      onClose={vi.fn()}
      onUpdateCategory={vi.fn()}
      onSplitDone={vi.fn()}
      source={SOURCE}
      onChanged={onChanged}
    />,
  );
  return { onChanged };
}

describe('DetailsDrawer', () => {
  beforeEach(() => {
    household.members = [];
    api.get.mockReset().mockResolvedValue({ data: [] });
    api.post.mockReset().mockResolvedValue({ data: { approved: 1, held: 0, heldStatements: [], heldStatementsWithheld: 0 } });
    api.delete.mockReset().mockResolvedValue({ data: {} });
  });

  it('heads a transfer to a named address with the name, not the address', () => {
    const address = '0xAAAA…1111';
    const name = 'Acme Co payback';
    renderDrawer(
      transaction({ counterpartyName: address, payee: { id: 'payee-1', name } }),
    );

    const header = document.querySelector('.seneca-tx-summary__merchant');
    expect(header).toHaveTextContent(name);
    expect(header).not.toHaveTextContent(address);
  });

  it('keeps the counterparty in the header when the payee has no usable name', () => {
    const counterparty = 'ACME Store';
    renderDrawer(
      transaction({ counterpartyName: counterparty, payee: { id: 'payee-1', name: '  ' } }),
    );

    expect(document.querySelector('.seneca-tx-summary__merchant')).toHaveTextContent(counterparty);
  });

  it('says which transaction it is before any action', () => {
    renderDrawer(transaction());

    expect(screen.getByText('Blue Bottle Coffee')).toBeInTheDocument();
    expect(screen.getByText('−$12.50')).toBeInTheDocument();
    expect(screen.getByText('october.pdf')).toBeInTheDocument();
    expect(screen.getByText('Chase · ••••1234')).toBeInTheDocument();
    expect(screen.getByText('sheet.unconfirmed')).toBeInTheDocument();
  });

  it('says a row the bank still holds is pending, whatever its approval', () => {
    renderDrawer(transaction({ isPending: true, isVerified: true }));

    expect(screen.getByText('badge')).toHaveClass('seneca-tx-summary__status--pending');
    expect(screen.queryByText('sheet.confirmed')).not.toBeInTheDocument();
  });

  it('offers no split or pairing for a pending row, as the server refuses them', () => {
    renderDrawer(transaction({ isPending: true }));
    expect(screen.queryByText('split')).not.toBeInTheDocument();

    renderDrawer(transaction({ id: 'tx-2' }));
    expect(screen.getByText('split')).toBeInTheDocument();
  });

  it('lists the actions with a line on what each means', () => {
    renderDrawer(transaction());

    expect(screen.getByText('sheet.splitHint')).toBeInTheDocument();
    expect(screen.getByText('sheet.contributionHint')).toBeInTheDocument();
    expect(screen.getByText('sheet.transferHint')).toBeInTheDocument();
  });

  it('starts a rule from the row, matching its payee as the bank wrote it', async () => {
    renderDrawer(transaction());

    fireEvent.click(screen.getByRole('button', { name: /drawer\.createFromRow/ }));

    // The rule editor page, filled in with the payee and the direction of the row.
    expect(router.push).toHaveBeenCalledWith(
      '/rules/new?payee=Blue+Bottle+Coffee&direction=expense',
    );
  });

  it('offers no rule from a private row', () => {
    renderDrawer(transaction({ isPrivate: true }));

    expect(screen.queryByRole('button', { name: /drawer\.createFromRow/ })).toBeNull();
  });

  it('names the rule that filed the row, linking to the rules page', () => {
    renderDrawer(
      transaction({
        category: { id: 'cat-1', name: 'Coffee' },
        categorySource: 'rule',
        categoryReason: 'Coffee shops',
      }),
    );

    expect(screen.getByText('drawer.fromRule').closest('a')?.getAttribute('href')).toBe('/rules');
  });

  it("links straight to the rule's own page once the rule is found by its name", async () => {
    api.get.mockImplementation(async (url: string) =>
      url === '/categorization-rules'
        ? {
            data: {
              data: [
                {
                  id: 'rule-7',
                  name: 'Coffee shops',
                  description: null,
                  conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'coffee' }],
                  matchMode: 'all',
                  result: { categoryId: 'cat-1' },
                  priority: 1,
                  isActive: true,
                  groupId: null,
                  matchCount: 1,
                  lastMatchedAt: null,
                  createdAt: '2026-09-01T10:00:00.000Z',
                  updatedAt: '2026-09-01T10:00:00.000Z',
                },
              ],
              total: 1,
            },
          }
        : { data: [] },
    );
    renderDrawer(
      transaction({
        category: { id: 'cat-1', name: 'Coffee' },
        categorySource: 'rule',
        categoryReason: 'Coffee shops',
      }),
    );

    await waitFor(() =>
      expect(screen.getByText('drawer.fromRule').closest('a')?.getAttribute('href')).toBe(
        '/rules/rule-7',
      ),
    );
  });

  it('confirms an unconfirmed row the way Review does, then hands back', async () => {
    const { onChanged } = renderDrawer(transaction());

    fireEvent.click(screen.getByRole('button', { name: 'sheet.confirm' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/review-inbox/transactions/approve', {
        ids: ['tx-1'],
      }),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('offers no confirm for a row already confirmed', () => {
    renderDrawer(transaction({ isVerified: true }));

    expect(screen.queryByRole('button', { name: 'sheet.confirm' })).toBeNull();
    expect(screen.getByText('sheet.confirmed')).toBeInTheDocument();
  });

  it('deletes only after asking once more', async () => {
    renderDrawer(transaction());

    fireEvent.click(screen.getByRole('button', { name: 'sheet.delete' }));
    expect(api.delete).not.toHaveBeenCalled();
    expect(screen.getByText('sheet.deleteQuestion')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'sheet.delete' }));

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/transactions/tx-1'));
  });

  it('links to the document the row was read from', () => {
    renderDrawer(transaction());

    expect(screen.getByText('sheet.openDocument').closest('a')).toHaveAttribute(
      'href',
      '/statements/st-1/edit',
    );
  });

  it('leaves the row out of budgets, or counts it again, from its switch', async () => {
    renderDrawer(transaction({ excludedFromBudgets: true }));
    const toggle = screen.getByRole('checkbox', { name: 'toggle' });
    expect(toggle).toBeChecked();

    fireEvent.click(toggle);

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/transactions/bulk-update', {
        items: [{ id: 'tx-1', updates: { excludedFromBudgets: false } }],
      }),
    );
  });

  it('offers a crypto row to count as income or spending instead of leaving budgets', async () => {
    renderDrawer(transaction({ cryptoWalletId: 'wallet-1' }));

    fireEvent.click(screen.getByRole('checkbox', { name: 'toggle' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/transactions/bulk-update', {
        items: [{ id: 'tx-1', updates: { countsAsFlow: true } }],
      }),
    );
  });

  it('shows the history of this row on its tab', () => {
    renderDrawer(transaction());

    fireEvent.click(screen.getByRole('tab', { name: 'tabHistory' }));

    expect(screen.getByText('history of tx-1')).toBeInTheDocument();
  });

  describe('the comment of a private row', () => {
    const ME = 'member-self';
    const PARTNER = 'member-partner';
    beforeEach(() => {
      household.members = [
        { memberId: ME, label: 'Member One', isSelf: true },
        { memberId: PARTNER, label: 'Member Two', isSelf: false },
      ];
      api.get.mockImplementation(async (url: string) =>
        url === '/transactions/tx-1/comment-edit'
          ? { data: { edit: { at: '2026-10-13T08:00:00.000Z', by: 'member', name: 'Member Two' } } }
          : { data: [] },
      );
    });

    it('shows its owner the comment, and who in the household rewrote it', async () => {
      renderDrawer(transaction({ isPrivate: true, ownerMemberId: ME, comments: 'A gift' }));

      expect((screen.getByLabelText('commentLabel') as HTMLInputElement).value).toBe('A gift');
      expect(await screen.findByText(/^commentEdited · Member Two · /)).toBeInTheDocument();
    });

    it("hides it on another member's private row, with nothing about who edited it", async () => {
      renderDrawer(transaction({ isPrivate: true, ownerMemberId: PARTNER, comments: '—' }));

      await waitFor(() => expect(screen.getByText('sheet.splitHint')).toBeInTheDocument());
      expect(screen.queryByLabelText('commentLabel')).toBeNull();
      expect(screen.queryByText(/commentEdited/)).toBeNull();
      expect(api.get).not.toHaveBeenCalledWith('/transactions/tx-1/comment-edit', expect.anything());
    });

    it('keeps a shared row as it was: anyone reads its comment', () => {
      renderDrawer(transaction({ ownerMemberId: PARTNER, comments: 'Team coffee' }));

      expect((screen.getByLabelText('commentLabel') as HTMLInputElement).value).toBe('Team coffee');
    });
  });
});
