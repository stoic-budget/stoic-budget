// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewTransactionItem } from '@/app/lib/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { UseReviewInboxResult } from '../hooks/useReviewInbox';
import { ReviewInboxView } from './ReviewInboxView';

vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ showConverted: false, workspaceCurrency: 'EUR' }),
}));

const appLocale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('@/app/i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/i18n')>()),
  useLocale: () => ({ locale: appLocale.current }),
}));

const reviewCounts = vi.hoisted(() => ({ current: {} as Record<string, number> }));
vi.mock('@/app/(main)/statements/components/hooks/useStatementReviewCounts', () => ({
  useStatementReviewCounts: () => reviewCounts.current,
}));
const confirmStatement = vi.hoisted(() => vi.fn());
vi.mock('@/app/(main)/statements/[id]/edit/hooks/useConfirmStatement', () => ({
  useConfirmStatement: (statementId: string) => ({
    confirming: false,
    confirmAll: async () => confirmStatement(statementId),
  }),
}));
// A swipe on one of its rows (the panel's own test swipes them) comes up as `onApprove(id)`.
vi.mock('@/app/(main)/statements/components/StatementTransactionsPanel', () => ({
  StatementTransactionsPanel: (props: {
    statementId: string;
    unconfirmedOnly?: boolean;
    swipe?: { onApprove: (id: string) => void };
  }) => (
    <div
      data-testid="statement-rows-panel"
      data-statement={props.statementId}
      data-unconfirmed-only={String(Boolean(props.unconfirmedOnly))}
    >
      {props.swipe ? (
        <button type="button" onClick={() => props.swipe?.onApprove('tx-b')}>
          swipe tx-b right
        </button>
      ) : null}
    </div>
  ),
}));
const phone = vi.hoisted(() => ({ current: false }));
vi.mock('@/app/hooks/useIsMobile', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/hooks/useIsMobile')>()),
  useIsMobile: () => phone.current,
}));

// The bulk bar's "always file" step reads the member's rights and saves rules; ReviewBulkBar.test covers it.
vi.mock('@/app/hooks/useWorkspacePermission', () => ({ useWorkspacePermission: () => false }));
vi.mock('@/app/components/rules/useRules', () => ({
  useSaveRule: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const routerPush = vi.fn();
// The picture tile fetches on its own and has its own tests.
vi.mock('@/app/components/item-images/ItemThumb', () => ({ ItemThumb: () => null }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
  usePathname: () => '/review',
  useSearchParams: () => new URLSearchParams(),
}));

const row = (overrides: Partial<ReviewTransactionItem>): ReviewTransactionItem => ({
  kind: 'transaction',
  id: 'tx-1',
  date: '2026-10-09',
  counterpartyName: 'Anthropic, PBC',
  paymentPurpose: '',
  payee: null,
  amount: 289,
  currency: 'ILS',
  transactionType: 'expense',
  categoryId: null,
  categoryName: 'Professional services',
  categorySource: 'manual',
  categoryReason: null,
  statementId: null,
  receiptId: null,
  document: null,
  ...overrides,
});

const items = [
  row({}),
  row({ id: 'tx-2', categorySource: 'history', categoryReason: 'Captions (captions.ai)' }),
];

const state = (overrides: Partial<UseReviewInboxResult> = {}): UseReviewInboxResult => ({
  kind: 'transaction',
  setKind: vi.fn(),
  reviewer: 'anyone',
  setReviewer: vi.fn(),
  canFilterByReviewer: false,
  from: '',
  to: '',
  setFrom: vi.fn(),
  setTo: vi.fn(),
  initialDateFilter: null,
  uncategorized: false,
  clearUncategorized: vi.fn(),
  page: {
    kind: 'transaction',
    counts: { transaction: 2, receipt: 0, duplicate: 0, subscription: 0 },
    items,
    total: 2,
    page: 1,
    limit: 50,
  } as UseReviewInboxResult['page'],
  items,
  categories: [],
  isPending: false,
  error: null,
  selected: new Set(),
  toggle: vi.fn(),
  selectIds: vi.fn(),
  clearSelection: vi.fn(),
  cursor: -1,
  setCursor: vi.fn(),
  move: vi.fn(),
  busy: false,
  approve: vi.fn(async () => undefined),
  setCategory: vi.fn(async () => undefined),
  resolveDuplicate: vi.fn(async () => undefined),
  approveReceipt: vi.fn(async () => undefined),
  decideSubscription: vi.fn(async () => undefined),
  ...overrides,
});

describe('ReviewInboxView', () => {
  beforeEach(() => {
    appLocale.current = 'en';
    phone.current = false;
    routerPush.mockReset();
    confirmStatement.mockReset();
  });

  it.each([
    [12.3456, 'KWD', '\u221212.346 KWD'],
    [1500.5, 'JPY', '\u22121,501 JPY'],
    [12.5, 'EUR', '\u221212.50 EUR'],
    [7, 'usdt', '\u22127.00 USDT'],
  ])('prints %s %s in the currency’s own digits, a code that is not a currency as itself', (amount, currency, shown) => {
    const only = [row({ amount, currency })];
    const { container } = renderWithQuery(
      <ReviewInboxView
        state={state({ items: only, page: { ...state().page, items: only } as never })}
      />,
    );
    const figure = container.querySelector('[data-testid="review-row"] .seneca-stmt-list-item__amount');
    expect(figure?.textContent).toBe(shown);
  });

  it('shows money in with a plus, so a salary does not look like a purchase', () => {
    const only = [row({ amount: 2200, currency: 'GBP', transactionType: 'income' })];
    const { container } = renderWithQuery(
      <ReviewInboxView
        state={state({ items: only, page: { ...state().page, items: only } as never })}
      />,
    );
    const figure = container.querySelector('[data-testid="review-row"] .seneca-stmt-list-item__amount');
    expect(figure?.textContent).toBe('+2,200.00 GBP');
  });

  it('sets the currency code apart from the figure', () => {
    const { container } = renderWithQuery(<ReviewInboxView state={state()} />);
    const amount = container.querySelector('[data-testid="review-row"] .seneca-stmt-list-item__amount');
    expect(amount?.textContent).toBe('\u2212289.00 ILS');
    expect(amount?.querySelector('.seneca-stmt-list-item__currency')?.textContent?.trim()).toBe(
      'ILS',
    );
  });

  it('names the category source only when it is not the hand-picked default', () => {
    renderWithQuery(<ReviewInboxView state={state()} />);
    expect(screen.queryByText(/Picked by hand/i)).toBeNull();
    expect(screen.getByText(/Captions \(captions\.ai\)/)).toBeInTheDocument();
  });

  it('gives each row a quiet approve link instead of an outlined button', () => {
    const { container } = renderWithQuery(<ReviewInboxView state={state()} />);
    const links = container.querySelectorAll('[data-testid="review-row"] .seneca-review-row-approve');
    expect(links).toHaveLength(2);
    expect(container.querySelector('[data-testid="review-row"] .MuiButton-root')).toBeNull();
  });

  it('greys out empty tab counts and drops the brackets', () => {
    const { container } = renderWithQuery(<ReviewInboxView state={state()} />);
    const counts = [...container.querySelectorAll('.seneca-review-tab-count')];
    expect(counts.map(count => count.textContent)).toEqual(['2', '0', '0', '0']);
    expect(counts[0].className).not.toContain('--zero');
    expect(counts[1].className).toContain('seneca-review-tab-count--zero');
    expect(container.textContent).not.toContain('(0)');
  });

  it('shows the "no category" filter it was opened with, counts what it lists, and clears it', () => {
    const clearUncategorized = vi.fn();
    const base = state();
    const { container } = renderWithQuery(
      <ReviewInboxView
        state={state({
          uncategorized: true,
          clearUncategorized,
          // The rows tab badge counts unconfirmed rows; filtered, it counts the list.
          page: { ...base.page, total: 4 } as UseReviewInboxResult['page'],
        })}
      />,
    );
    const counts = [...container.querySelectorAll('.seneca-review-tab-count')];
    expect(counts[0].textContent).toBe('4');

    screen.getByRole('button', { name: /filterUncategorized|No category/ }).click();
    expect(clearUncategorized).toHaveBeenCalled();
  });

  it('opens the category drawer from an empty category slot instead of the document', async () => {
    const setCategory = vi.fn(async () => undefined);
    const push = vi.fn();
    routerPush.mockImplementation(push);
    renderWithQuery(
      <ReviewInboxView
        state={state({
          setCategory,
          items: [row({ categoryName: null, document: { source: 'statement', id: 's-1', fileName: 'a.pdf', fileType: 'pdf' } })],
          categories: [
            { id: '11111111-1111-4111-8111-111111111111', name: 'Groceries', type: 'expense', isEnabled: true },
          ] as UseReviewInboxResult['categories'],
        })}
      />,
    );

    screen.getAllByTestId('no-category-badge')[0].click();
    expect(push).not.toHaveBeenCalled();

    (await screen.findByText('Groceries')).click();
    expect(setCategory).toHaveBeenCalledWith('tx-1', '11111111-1111-4111-8111-111111111111');
  });

  it('shows the keyboard hints only once something is selected', () => {
    const { container, unmount } = renderWithQuery(<ReviewInboxView state={state()} />);
    expect(container.textContent).not.toMatch(/j\/k/);
    unmount();
    const selected = renderWithQuery(
      <ReviewInboxView state={state({ selected: new Set(['tx-1']) })} />,
    );
    expect(selected.container.textContent).toMatch(/j\/k/);
  });

  it("names a system category the workspace list does not hold in the reader's language", () => {
    appLocale.current = 'ru';
    renderWithQuery(
      <ReviewInboxView
        state={state({ items: [row({ categoryId: 'c-ads', categoryName: 'Advertising' })] })}
      />,
    );

    expect(screen.getByTitle('Реклама')).toHaveTextContent('Реклама');
    expect(screen.queryByText('Advertising')).toBeNull();
  });
  describe('a statement with several waiting rows', () => {
    const statement = {
      source: 'statement' as const,
      id: 'stmt-1',
      fileName: 'example-bank-2026-01.pdf',
      fileType: 'pdf',
    };
    const statementRows = [
      row({ id: 'tx-a', date: '2026-01-30', document: statement, statementId: statement.id }),
      row({ id: 'tx-b', date: '2026-01-05', document: statement, statementId: statement.id }),
    ];
    // The statement's own count: the page holds only the first rows of the queue.
    const waitingOnServer = 72;

    beforeEach(() => {
      reviewCounts.current = { [statement.id]: waitingOnServer };
    });

    it('shows one Documents-style line with the statement count, its rows folded', () => {
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows })} />);
      expect(screen.getAllByTestId('review-document-group')).toHaveLength(1);
      expect(screen.getByText(statement.fileName)).toBeInTheDocument();
      const toggle = screen.getByRole('button', { name: new RegExp(String(waitingOnServer)) });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryAllByTestId('review-row')).toHaveLength(0);
      expect(screen.queryByTestId('statement-rows-panel')).toBeNull();
    });

    it("opens the Documents rows panel on its toggle, with only the statement's waiting rows", async () => {
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows })} />);
      screen.getByRole('button', { name: new RegExp(String(waitingOnServer)) }).click();
      const panel = await screen.findByTestId('statement-rows-panel');
      expect(panel).toHaveAttribute('data-statement', statement.id);
      expect(panel).toHaveAttribute('data-unconfirmed-only', 'true');
      expect(routerPush).not.toHaveBeenCalled();
    });

    // #1819: the swipe hint promised a swipe these rows did not have.
    it('lets a phone swipe the opened rows to approve them, as the hint above says', async () => {
      phone.current = true;
      const approve = vi.fn(async () => undefined);
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows, approve })} />);
      expect(screen.getByText('Swipe right to approve, left to skip')).toBeInTheDocument();
      screen.getByRole('button', { name: new RegExp(String(waitingOnServer)) }).click();

      (await screen.findByRole('button', { name: 'swipe tx-b right' })).click();

      expect(approve).toHaveBeenCalledWith(undefined, ['tx-b']);
    });

    it('keeps the opened rows unswipeable on a computer', async () => {
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows })} />);
      screen.getByRole('button', { name: new RegExp(String(waitingOnServer)) }).click();

      await screen.findByTestId('statement-rows-panel');
      expect(screen.queryByRole('button', { name: 'swipe tx-b right' })).toBeNull();
    });

    it("confirms with the statement page's own action", () => {
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows })} />);
      screen.getByRole('button', { name: 'Confirm all' }).click();
      expect(confirmStatement).toHaveBeenCalledWith(statement.id);
      expect(routerPush).not.toHaveBeenCalled();
    });

    it('opens the statement on a click on its line', () => {
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows })} />);
      screen.getByTestId('review-document-group').click();
      expect(routerPush).toHaveBeenCalledWith(`/statements/${statement.id}/edit`);
    });

    it('opens the statement from the keyboard: its file name is a button', () => {
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows })} />);
      const name = screen.getByText(statement.fileName).closest('button');
      expect(name).not.toBeNull();
      name?.click();
      expect(routerPush).toHaveBeenCalledWith(`/statements/${statement.id}/edit`);
    });

    it('names both currencies of a statement that is not in its account’s (#675)', () => {
      const dollars = { ...statement, currencyMismatch: { statementCurrency: 'USD', accountCurrency: 'EUR' } };
      renderWithQuery(
        <ReviewInboxView
          state={state({ items: statementRows.map(r => ({ ...r, document: dollars })) })}
        />,
      );
      expect(screen.getByTestId('review-currency-mismatch')).toHaveTextContent('USD statement, EUR account');
    });

    it('says nothing of currency for a statement in its account’s', () => {
      renderWithQuery(<ReviewInboxView state={state({ items: statementRows })} />);
      expect(screen.queryByTestId('review-currency-mismatch')).toBeNull();
    });

    it('lists every row on the duplicates tab', () => {
      renderWithQuery(
        <ReviewInboxView
          state={state({
            kind: 'duplicate',
            items: statementRows.map(r => ({
              ...r,
              kind: 'duplicate' as const,
              duplicateOfId: null,
              confidence: null,
            })) as unknown as UseReviewInboxResult['items'],
          })}
        />,
      );
      expect(screen.queryByTestId('review-document-group')).toBeNull();
      expect(screen.getAllByTestId('review-row')).toHaveLength(statementRows.length);
    });
  });
});
