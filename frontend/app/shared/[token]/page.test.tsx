// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import content from './page.content';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('../../lib/api', () => ({ default: api }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: (_name: string, data: unknown) => data,
}));
vi.mock('next/navigation', () => ({ useParams: () => ({ token: 'link-token' }) }));
vi.mock('../../components/TransactionsView', () => ({
  default: ({ transactions }: { transactions: unknown[] }) => (
    <div data-testid="rows">{transactions.length} rows</div>
  ),
}));
// The page's own English texts, built the way the app builds them.
vi.mock('@/app/i18n', async () => {
  const { getDictionary } = await import('react-intlayer');
  const dictionary = (await import('./page.content')).default;
  const english = getDictionary(dictionary as never, 'en' as never);
  return { useIntlayer: () => english, useLocale: () => ({ locale: 'en' }) };
});

import SharedFilePage from './page';

const english = (node: unknown) => (node as { translation: { en: string } }).translation.en;
const texts = {
  passwordRequired: english(content.content.errors.passwordRequired),
  passwordInvalid: english(content.content.errors.passwordInvalid),
  noAccess: english(content.content.errors.noTransactionsAccess),
  noTransactions: english(content.content.errors.noTransactions),
  hidden: english(content.content.cards.transactionsHidden),
  transactions: english(content.content.cards.transactions),
};

const refused = (code: string) => ({
  isAxiosError: true,
  response: { status: 401, data: { success: false, error: { code, message: code } } },
});
const row = (id: string) => ({ id, amount: '10.00', currency: 'EUR' });
const fileAccess = (permission: 'view' | 'download', rows: unknown[]) => ({
  statement: {
    id: 'statement-1',
    fileName: 'acme-bank-march.pdf',
    bankName: 'ACME Bank',
    fileSize: 2048,
    accountNumber: null,
  },
  transactions: rows,
  permission,
  canDownload: permission !== 'view',
});
/** The "Transactions" tile; the list below has a heading of the same word. */
const transactionsTile = () => {
  const tile = screen
    .getAllByText(texts.transactions)
    .map(label => label.closest('.MuiCardContent-root'))
    .find(Boolean);
  return within(tile as HTMLElement);
};

describe('shared file page', () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it('says the password is wrong when it is, not that one is needed', async () => {
    api.get
      .mockRejectedValueOnce(refused('STORAGE_PASSWORD_REQUIRED'))
      .mockRejectedValueOnce(refused('STORAGE_PASSWORD_INVALID'));
    render(<SharedFilePage />);

    expect((await screen.findByRole('alert')).textContent).toBe(texts.passwordRequired);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'guess-1' } });
    fireEvent.click(screen.getByRole('button'));

    expect(await screen.findByText(texts.passwordInvalid)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(texts.passwordInvalid);
    expect(api.get).toHaveBeenLastCalledWith('/storage/shared/link-token', {
      headers: { 'x-share-password': 'guess-1' },
    });
  });

  it('shows a dash and the reason, not 0, on a view-only link', async () => {
    api.get.mockResolvedValueOnce({ data: fileAccess('view', []) });
    render(<SharedFilePage />);

    await screen.findAllByText(texts.transactions);
    const tile = transactionsTile();
    expect(tile.getByText('—')).toBeTruthy();
    expect(tile.getByText(texts.hidden)).toBeTruthy();
    expect(tile.queryByText('0')).toBeNull();
    expect(screen.getByText(texts.noAccess)).toBeTruthy();
  });

  it('shows the real count and the rows on a download link', async () => {
    api.get.mockResolvedValueOnce({
      data: fileAccess('download', [row('t-1'), row('t-2'), row('t-3')]),
    });
    render(<SharedFilePage />);

    await screen.findAllByText(texts.transactions);
    expect(transactionsTile().getByText('3')).toBeTruthy();
    expect(screen.getByTestId('rows').textContent).toBe('3 rows');
    expect(screen.queryByText(texts.hidden)).toBeNull();
  });

  it('says a file with no rows has none, not that the link may not show them', async () => {
    api.get.mockResolvedValueOnce({ data: fileAccess('download', []) });
    render(<SharedFilePage />);

    expect(await screen.findByText(texts.noTransactions)).toBeTruthy();
    expect(transactionsTile().getByText('0')).toBeTruthy();
    expect(screen.queryByText(texts.noAccess)).toBeNull();
  });
});
