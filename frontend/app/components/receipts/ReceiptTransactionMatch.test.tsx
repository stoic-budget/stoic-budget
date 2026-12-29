import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReceiptRecord, ReceiptSplitSuggestion } from '@/app/lib/api';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { useReceiptMatchCandidates } from './hooks/useReceiptMatchCandidates';
import { ReceiptTransactionMatch as MatchView } from './ReceiptTransactionMatch';

/** The component as the receipt page renders it: the page reads the bank rows and hands them in. */
function ReceiptTransactionMatch(props: Omit<ComponentProps<typeof MatchView>, 'matches'>) {
  return <MatchView {...props} matches={useReceiptMatchCandidates(props.receipt)} />;
}

const api = vi.hoisted(() => ({
  splitSuggestion: vi.fn(),
  splitByLineItems: vi.fn(),
  transactionMatches: vi.fn(),
  post: vi.fn(),
}));

vi.mock('@/app/lib/api', () => ({
  default: { post: api.post },
  receiptsApi: {
    splitSuggestion: api.splitSuggestion,
    splitByLineItems: api.splitByLineItems,
    transactionMatches: api.transactionMatches,
  },
}));

vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ workspaceCurrency: 'GBP' }),
}));

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

vi.mock('@/app/i18n', async () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: (await vi.importActual<typeof import('react-intlayer')>('react-intlayer'))
    .useIntlayer,
}));

/** A split chip's label: the category is text, the amount its own (redactable) span. */
const chipLabel =
  (pattern: RegExp) =>
  (_: string, element: Element | null): boolean =>
    !!element?.classList.contains('MuiChip-label') && pattern.test(element.textContent ?? '');

const receipt = {
  id: 'r1',
  status: 'approved',
  transactionId: 't1',
  parsedData: {
    lineItems: [
      { description: 'Milk', amount: 4 },
      { description: 'Shampoo', amount: 6 },
    ],
  },
} as unknown as ReceiptRecord;

const categories = [
  { id: 'food', name: 'Food', isEnabled: true },
  { id: 'home', name: 'Household', isEnabled: true },
];

const suggestion = (overrides: Partial<ReceiptSplitSuggestion> = {}): ReceiptSplitSuggestion => ({
  transactionId: 't1',
  total: 11,
  currency: 'EUR',
  parts: [],
  splittable: false,
  items: [
    { description: 'Milk', amount: 4, categoryId: 'food' },
    { description: 'Shampoo', amount: 6, categoryId: null },
  ],
  alreadySplit: false,
  fallbackCategoryId: 'food',
  ...overrides,
});

const renderMatch = (onChanged = vi.fn(async () => undefined)) =>
  render(
    <ReceiptTransactionMatch
      receipt={receipt}
      categories={categories}
      saving={false}
      onApprove={vi.fn(async () => undefined)}
      onChanged={onChanged}
    />,
  );

describe('ReceiptTransactionMatch split by items', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lets the user move an item to another category before anything is booked', async () => {
    api.splitSuggestion.mockResolvedValue(suggestion());
    api.splitByLineItems.mockResolvedValue({});
    renderMatch();

    fireEvent.click(screen.getByRole('button', { name: 'Split by line items' }));

    // Both lines landed in Food (the open one via the fallback): nothing to split yet.
    await screen.findByText(chipLabel(/Food: €11\.00/));
    expect(screen.queryByRole('button', { name: 'Apply split' })).toBeNull();
    expect(api.splitByLineItems).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Category for “Shampoo”'));
    fireEvent.click(screen.getByRole('button', { name: 'Household' }));

    expect(screen.getByText(chipLabel(/Household: €6\.60/))).toBeTruthy();
    expect(screen.getByText(chipLabel(/Food: €4\.40/))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Apply split' }));

    await waitFor(() =>
      expect(api.splitByLineItems).toHaveBeenCalledWith('r1', [
        { description: 'Milk', amount: 4, categoryId: 'food' },
        { description: 'Shampoo', amount: 6, categoryId: 'home' },
      ]),
    );
    expect(await screen.findByRole('button', { name: 'Undo split' })).toBeTruthy();
  });

  it('offers undo straight away when the receipt says its transaction is split', () => {
    render(
      <ReceiptTransactionMatch
        receipt={{ ...receipt, transactionSplit: true }}
        categories={categories}
        saving={false}
        onApprove={vi.fn(async () => undefined)}
        onChanged={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByRole('button', { name: 'Undo split' })).toBeTruthy();
    expect(api.splitSuggestion).not.toHaveBeenCalled();
  });

  it('offers to undo a split the transaction already has', async () => {
    api.splitSuggestion.mockResolvedValue(suggestion({ alreadySplit: true, items: [] }));
    api.post.mockResolvedValue({});
    const onChanged = vi.fn(async () => undefined);
    renderMatch(onChanged);

    fireEvent.click(screen.getByRole('button', { name: 'Split by line items' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo split' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/transactions/t1/unsplit'));
    expect(onChanged).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Split by line items' })).toBeTruthy();
  });
  it("shows the server's reason when the undo is refused, and keeps the split", async () => {
    const reason = 'Cannot unsplit a transaction whose parts are part of a filed tax return';
    api.post.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 400,
        data: { error: { code: 'TRANSACTION_UNSPLIT_TAX_LOCKED', message: reason } },
      },
    });
    const onChanged = vi.fn(async () => undefined);
    render(
      <ReceiptTransactionMatch
        receipt={{ ...receipt, transactionSplit: true }}
        categories={categories}
        saving={false}
        onApprove={vi.fn(async () => undefined)}
        onChanged={onChanged}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Undo split' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
    expect(toast.error).not.toHaveBeenCalledWith('Failed to split');
    expect(onChanged).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Undo split' })).toBeTruthy();
  });
  it('says the split could not be undone, in its own words, when no answer came', async () => {
    api.post.mockRejectedValue({ isAxiosError: true, code: 'ERR_NETWORK', message: 'Network Error' });
    render(
      <ReceiptTransactionMatch
        receipt={{ ...receipt, transactionSplit: true }}
        categories={categories}
        saving={false}
        onApprove={vi.fn(async () => undefined)}
        onChanged={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Undo split' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to split'));
    expect(toast.error).not.toHaveBeenCalledWith('Network Error');
  });
  it('says the split could not be undone, in its own words, when the server failed', async () => {
    api.post.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 500,
        data: { error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' } },
      },
    });
    render(
      <ReceiptTransactionMatch
        receipt={{ ...receipt, transactionSplit: true }}
        categories={categories}
        saving={false}
        onApprove={vi.fn(async () => undefined)}
        onChanged={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Undo split' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to split'));
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});

describe('ReceiptTransactionMatch attach', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('attaches the bank row on screen, not whatever the suggestion says by the time of the click', async () => {
    const draft = {
      id: 'r2',
      status: 'draft',
      transactionId: null,
      parsedData: {},
      metadata: { transactionMatch: { kind: 'single', transactionIds: ['bank-row'], score: 1 } },
    } as unknown as ReceiptRecord;
    api.transactionMatches.mockResolvedValue({
      suggestion: draft.metadata?.transactionMatch,
      data: [
        {
          id: 'bank-row',
          transactionDate: '2026-11-01',
          counterpartyName: 'ACME Store',
          amount: 80,
          currency: 'EUR',
        },
      ],
    });
    const onApprove = vi.fn(async () => undefined);
    render(
      <ReceiptTransactionMatch
        receipt={draft}
        categories={categories}
        saving={false}
        onApprove={onApprove}
        onChanged={vi.fn(async () => undefined)}
      />,
    );

    const line = await screen.findByText(/ACME Store/);
    // The day in the reader's date format, not the stored "2026-11-01".
    expect(line.textContent).toContain(formatStoredDate(new Date(2026, 10, 1)));
    expect(line.textContent).not.toContain('2026-11-01');
    fireEvent.click(screen.getByRole('button', { name: 'Approve & attach' }));

    expect(onApprove).toHaveBeenCalledWith({ transactionId: 'bank-row' });
  });
});

describe('ReceiptTransactionMatch picking a bank row by hand (#1795)', () => {
  const SHOP = 'ACME Store London';
  const RECEIPT_TOTAL = 30;
  const usdRow = {
    id: 'shop-usd',
    transactionDate: '2026-11-22',
    counterpartyName: SHOP,
    amount: 38.1,
    currency: 'USD',
    score: 0,
    daysApart: 0,
  };
  const tipRow = { ...usdRow, id: 'shop-tip', amount: RECEIPT_TOTAL + 6, currency: 'GBP' };
  const unmatched = {
    id: 'r3',
    status: 'draft',
    transactionId: null,
    parsedData: { amount: RECEIPT_TOTAL, currency: 'GBP', date: '2026-11-22', vendor: SHOP },
    metadata: { transactionMatch: null },
  } as unknown as ReceiptRecord;

  const renderUnmatched = (onApprove = vi.fn(async () => undefined), draft = unmatched) =>
    render(
      <ReceiptTransactionMatch
        receipt={draft}
        categories={categories}
        saving={false}
        onApprove={onApprove}
        onChanged={vi.fn(async () => undefined)}
      />,
    );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists the rows near the date, says how each differs, and attaches the one picked', async () => {
    api.transactionMatches.mockResolvedValue({ suggestion: null, data: [usdRow, tipRow] });
    const onApprove = vi.fn(async () => undefined);
    renderUnmatched(onApprove);

    expect(await screen.findByText('Is this receipt already a bank transaction?')).toBeTruthy();
    expect(screen.getByText(/it keeps its own amount, and that amount is what counts/)).toBeTruthy();
    expect(screen.getByText('Another currency than the receipt (£30.00)')).toBeTruthy();
    expect(screen.getByText('£6.00 more than the receipt')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /\$38\.10/ }));

    expect(onApprove).toHaveBeenCalledWith({ transactionId: usdRow.id });
  });

  it('says in words that no bank row is near, and offers none', async () => {
    api.transactionMatches.mockResolvedValue({ suggestion: null, data: [] });
    renderUnmatched();

    expect(await screen.findByText(/No bank transaction within 7 days/)).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it("tells a member the suggested match isn't theirs, never that nothing matched, and lets them book new on purpose", async () => {
    api.transactionMatches.mockResolvedValue({ suggestion: null, suggestionUnavailable: true, data: [] });
    const onApprove = vi.fn(async () => undefined);
    renderUnmatched(onApprove);

    expect(await screen.findByText(/suggested match isn't available to you/)).toBeTruthy();
    expect(screen.queryByText(/No bank transaction within 7 days/)).toBeNull();
    expect(screen.queryByText(/No bank row was matched automatically/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Book as a new transaction' }));

    expect(onApprove).toHaveBeenCalledWith({ transactionId: null });
  });

  it('says nothing for a receipt without an amount: the server looks for no row', async () => {
    api.transactionMatches.mockResolvedValue({ suggestion: null, data: [] });
    const { container } = renderUnmatched(vi.fn(async () => undefined), {
      ...unmatched,
      parsedData: { date: '2026-11-22' },
    } as unknown as ReceiptRecord);

    await waitFor(() => expect(api.transactionMatches).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('keeps the last answer on screen while an edit asks again, and never attaches nothing', async () => {
    const stale = {
      ...unmatched,
      metadata: {
        transactionMatch: { kind: 'single', transactionIds: ['taken-row'], score: 1, computedAt: 'x' },
      },
    } as unknown as ReceiptRecord;
    api.transactionMatches.mockResolvedValueOnce({ suggestion: null, data: [usdRow] });
    const onApprove = vi.fn(async () => undefined);
    const props = { categories, saving: false, onApprove, onChanged: vi.fn(async () => undefined) };
    const { rerender } = render(<ReceiptTransactionMatch receipt={stale} {...props} />);
    expect(await screen.findByText('Is this receipt already a bank transaction?')).toBeTruthy();

    // An autosave corrects the amount; the next answer takes a while.
    api.transactionMatches.mockReturnValueOnce(new Promise(() => undefined));
    const edited = { ...stale, parsedData: { ...stale.parsedData, amount: RECEIPT_TOTAL + 1 } };
    rerender(<ReceiptTransactionMatch receipt={edited as ReceiptRecord} {...props} />);

    await waitFor(() => expect(api.transactionMatches).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Is this receipt already a bank transaction?')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve & attach' })).toBeNull();
    expect(onApprove).not.toHaveBeenCalled();
  });

  it('offers the rows when the answer carries none of the suggested ones', async () => {
    api.transactionMatches.mockResolvedValue({
      suggestion: { kind: 'single', transactionIds: ['not-listed'], score: 1, computedAt: 'x' },
      data: [usdRow],
    });
    renderUnmatched();

    expect(await screen.findByText('Is this receipt already a bank transaction?')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve & attach' })).toBeNull();
  });

  it('offers no attach while the stored match has no row on screen yet', async () => {
    const stored = {
      ...unmatched,
      metadata: { transactionMatch: { kind: 'single', transactionIds: ['bank-row'], score: 1 } },
    } as unknown as ReceiptRecord;
    api.transactionMatches.mockReturnValue(new Promise(() => undefined));
    const onApprove = vi.fn(async () => undefined);
    renderUnmatched(onApprove, stored);

    const attach = screen.getByRole('button', { name: 'Approve & attach' });
    expect((attach as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(attach);
    expect(onApprove).not.toHaveBeenCalled();
  });

  it('says the receipt names no currency instead of calling a row another currency', async () => {
    api.transactionMatches.mockResolvedValue({ suggestion: null, data: [usdRow] });
    renderUnmatched(vi.fn(async () => undefined), {
      ...unmatched,
      parsedData: { ...unmatched.parsedData, currency: '' },
    } as unknown as ReceiptRecord);

    expect(await screen.findByText('The receipt names no currency (30.00)')).toBeTruthy();
    expect(screen.queryByText(/Another currency than the receipt/)).toBeNull();
  });

  it('shows a receipt line in the receipt currency when the bank row is in another', async () => {
    api.splitSuggestion.mockResolvedValue(suggestion({ currency: 'USD', total: 38.1 }));
    render(
      <ReceiptTransactionMatch
        receipt={{ ...receipt, parsedData: { ...receipt.parsedData, currency: 'GBP' } }}
        categories={categories}
        saving={false}
        onApprove={vi.fn(async () => undefined)}
        onChanged={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Split by line items' }));

    expect(await screen.findByText('£4.00')).toBeTruthy();
    expect(screen.getByText(chipLabel(/Food: \$38\.10/))).toBeTruthy();
  });

  it('offers the rows by hand when the stored match is gone by the time the page asks', async () => {
    const stale = {
      ...unmatched,
      metadata: { transactionMatch: { kind: 'single', transactionIds: ['taken-row'], score: 1 } },
    } as unknown as ReceiptRecord;
    api.transactionMatches.mockResolvedValue({ suggestion: null, data: [usdRow] });
    renderUnmatched(vi.fn(async () => undefined), stale);

    expect(await screen.findByText('Is this receipt already a bank transaction?')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve & attach' })).toBeNull();
  });

  it('shows the lines of a receipt with no currency in the workspace currency', async () => {
    api.splitSuggestion.mockResolvedValue(suggestion({ currency: 'USD', total: 38.1 }));
    render(
      <ReceiptTransactionMatch
        receipt={{ ...receipt, parsedData: { ...receipt.parsedData, currency: '' } }}
        categories={categories}
        saving={false}
        onApprove={vi.fn(async () => undefined)}
        onChanged={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Split by line items' }));

    expect(await screen.findByText('£4.00')).toBeTruthy();
  });
});
