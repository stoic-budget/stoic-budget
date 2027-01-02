// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { IntlayerProviderContent } from 'react-intlayer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditableReceiptParsedData } from '@/app/components/receipts/receipt-types';
import type { ReceiptRecord } from '@/app/lib/api';
import { receiptRecord } from '@/app/test/fixtures/contracts';
import { ReceiptAttachedNotice } from '../ReceiptAttachedNotice';
import { buildInitialForm } from '../receipt-form';
import { useReceiptAutosave } from './useReceiptAutosave';

const patch = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({ default: { patch } }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateDocumentLists: () => {} }));
vi.mock('@/app/contexts/WorkspaceContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/contexts/WorkspaceContext')>()),
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ workspaceCurrency: 'EUR' }),
}));

const categories = [
  { id: 'cat-groceries', name: 'Groceries', isEnabled: true },
  { id: 'cat-gifts', name: 'Gifts', isEnabled: true },
];

/** A receipt attached to a bank row filed under Groceries; the receipt has no category of its own. */
const attached = receiptRecord({
  id: 'receipt-1',
  status: 'approved',
  parsedData: { vendor: 'Example Florist', amount: 15, currency: 'EUR', date: '2026-09-14' },
  attachedRow: {
    id: 'row-1',
    statementId: null,
    transactionDate: '2026-09-14',
    amount: 15,
    currency: 'EUR',
    amountForeign: null,
    amountForeignCurrency: null,
    transactionType: 'expense',
    counterpartyName: 'EXAMPLE FLORIST',
    categoryId: 'cat-groceries',
    splitTotal: null,
    splitCategoryIds: null,
    taxLocked: false,
    paidInCharges: null,
  },
});

let pick: (categoryId: string) => void = () => {};

function Harness() {
  const [receipt, setReceipt] = useState<ReceiptRecord | null>(attached);
  const [form, setForm] = useState<EditableReceiptParsedData>(buildInitialForm(attached, 'EUR'));
  const { handleFormChange } = useReceiptAutosave(receipt, setReceipt, setForm);
  pick = categoryId => handleFormChange({ ...form, categoryId });
  return receipt?.attachedRow ? (
    <ReceiptAttachedNotice row={receipt.attachedRow} receipt={receipt.parsedData} categories={categories} />
  ) : null;
}

describe('useReceiptAutosave on an attached receipt (#1804)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    patch.mockReset();
    patch.mockResolvedValue({ data: {} });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <IntlayerProviderContent locale="en" setLocale={() => undefined}>
          <Harness />
        </IntlayerProviderContent>,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const settle = async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
  };
  const sentCategories = () =>
    patch.mock.calls.map(call => (call[1] as { parsedData: { categoryId?: string } }).parsedData.categoryId);

  it("sends a pick back to the row's old category after another pick", async () => {
    act(() => pick('cat-gifts'));
    await settle();
    act(() => pick('cat-groceries'));
    await settle();

    expect(sentCategories()).toEqual(['cat-gifts', 'cat-groceries']);
  });

  it('names the picked category in the notice once it is saved', async () => {
    expect(container.textContent).toContain('filed under Groceries');

    act(() => pick('cat-gifts'));
    await settle();

    expect(container.textContent).toContain('filed under Gifts');
  });
});

it('takes the reading notes from the saved receipt', async () => {
  vi.useFakeTimers();
  patch.mockResolvedValue({ data: { parsedData: { validationIssues: [] } } });
  const unread = receiptRecord({
    id: 'receipt-2',
    parsedData: { validationIssues: ['scan_not_read'] },
  });
  let issues: readonly string[] | undefined;
  let fill = () => {};
  function Unread() {
    const [receipt, setReceipt] = useState<ReceiptRecord | null>(unread);
    const { handleFormChange } = useReceiptAutosave(receipt, setReceipt, () => {});
    issues = receipt?.parsedData?.validationIssues;
    fill = () =>
      handleFormChange({ ...buildInitialForm(unread, 'EUR'), amount: 12, date: '2026-09-14' });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      <IntlayerProviderContent locale="en">
        <Unread />
      </IntlayerProviderContent>,
    ),
  );
  await act(async () => {
    fill();
    await vi.advanceTimersByTimeAsync(300);
  });

  expect(issues).toEqual([]);
  act(() => root.unmount());
  vi.useRealTimers();
});
