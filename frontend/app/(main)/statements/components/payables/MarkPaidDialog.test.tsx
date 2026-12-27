// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payable } from '@/app/lib/payables-api';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { MarkPaidDialog } from './MarkPaidDialog';
import { categoryItem, walletItem } from '@/app/test/fixtures/contracts';
import { localToday } from '@/app/lib/local-today';

const appLocale = vi.hoisted(() => ({ current: 'en' }));

const apiMocks = vi.hoisted(() => ({
  paymentCandidates: vi.fn(),
  payments: vi.fn(),
  rejectMatch: vi.fn(),
  apiQuery: vi.fn(),
}));

vi.mock('@/app/lib/payables-api', () => ({
  payablesApi: {
    paymentCandidates: apiMocks.paymentCandidates,
    payments: apiMocks.payments,
    rejectMatch: apiMocks.rejectMatch,
  },
}));

vi.mock('@/app/lib/query-fn', () => ({
  apiQuery: apiMocks.apiQuery,
}));

vi.mock('@/app/hooks/useWorkspaceId', () => ({
  useWorkspaceId: () => 'workspace-1',
}));

// Every label reads as its own key, so the test finds controls by key. Nested
// dictionaries (the category drawer's `dialog.createTitle`) read the same way.
const label = (key: string): { value: string } =>
  new Proxy({ value: key } as Record<string, unknown>, {
    get: (target, prop) => (prop in target ? target[prop as string] : label(String(prop))),
  }) as { value: string };
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_target, key) => label(String(key)) }) as Record<
      string,
      { value: string }
    >,
  useLocale: () => ({ locale: appLocale.current }),
}));

const payable = {
  id: 'payable-1',
  direction: 'payable',
  vendor: 'Acme',
  amount: '120.00',
  paidAmount: '0.00',
  currency: 'eur',
} as Payable;

const candidate = (id: string, vendorMatch = false) => ({
  id,
  transactionDate: '2026-09-20',
  amount: '120.00',
  currency: 'EUR',
  counterpartyName: `Payee ${id}`,
  paymentPurpose: 'Invoice',
  vendorMatch,
});

function renderDialog(bill: Payable = payable) {
  const onConfirm = vi.fn();
  const onRemovePayment = vi.fn();
  renderWithQuery(
    <MarkPaidDialog
      payable={bill}
      submitting={false}
      onClose={vi.fn()}
      onConfirm={onConfirm}
      onRemovePayment={onRemovePayment}
    />,
  );
  return { onConfirm, onRemovePayment };
}

const amountField = () => screen.getByLabelText('amount', { selector: 'input' });

describe('MarkPaidDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appLocale.current = 'en';
    apiMocks.payments.mockResolvedValue([]);
    apiMocks.apiQuery.mockImplementation(async ({ url }: { url: string }) =>
      url === '/wallets'
        ? [
            walletItem({ id: 'wallet-usd', name: 'Dollars', currency: 'USD' }),
            walletItem({ id: 'wallet-eur', name: 'Till', currency: 'EUR' }),
          ]
        : [
            categoryItem({ id: 'cat-in', name: 'Sales', type: 'income' }),
            categoryItem({ id: 'cat-out', name: 'Services' }),
          ],
    );
  });

  it('opens on the matching bank transactions and links the chosen one', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([candidate('tx-1', true), candidate('tx-2')]);
    const { onConfirm } = renderDialog();

    expect(await screen.findByText('Payee tx-1 — Invoice')).toBeInTheDocument();
    expect(screen.getByText('vendorMatch')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Payee tx-2/));
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(payable, {
      kind: 'full',
      payload: { linkedTransactionId: 'tx-2' },
    });
  });

  it('asks why a bill paid after its due date was late, and sends the answer with the payment', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([candidate('tx-1', true)]);
    const late = { ...payable, dueDate: '2026-09-10' } as Payable;
    const { onConfirm } = renderDialog(late);

    expect(await screen.findByText('Payee tx-1 — Invoice')).toBeInTheDocument();
    expect(screen.getByText('question')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'forgot' }));
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(late, {
      kind: 'full',
      payload: { linkedTransactionId: 'tx-1' },
      lateReason: 'forgot',
    });
  });

  it('pays without a reason when the question is skipped', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([candidate('tx-1', true)]);
    const late = { ...payable, dueDate: '2026-09-10' } as Payable;
    const first = renderDialog(late);
    expect(await screen.findByText('Payee tx-1 — Invoice')).toBeInTheDocument();
    expect(screen.getByText('question')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));
    expect(first.onConfirm).toHaveBeenCalledWith(late, {
      kind: 'full',
      payload: { linkedTransactionId: 'tx-1' },
    });
  });

  it('asks nothing when the payment came before the due date', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([candidate('tx-1', true)]);
    renderDialog({ ...payable, dueDate: '2026-09-25' } as Payable);
    expect(await screen.findByText('Payee tx-1 — Invoice')).toBeInTheDocument();
    expect(screen.queryByText('question')).toBeNull();
  });

  it('refuses a proposed row for good: "not this payment" asks again without it', async () => {
    apiMocks.paymentCandidates
      .mockResolvedValueOnce([candidate('tx-1', true), candidate('tx-2')])
      .mockResolvedValue([candidate('tx-2')]);
    apiMocks.rejectMatch.mockResolvedValue(payable);
    const { onConfirm } = renderDialog();

    expect(await screen.findByText('Payee tx-1 — Invoice')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'notThisPayment' })[0]);

    await waitFor(() => expect(apiMocks.rejectMatch).toHaveBeenCalledWith('payable-1', 'tx-1'));
    await waitFor(() => expect(screen.queryByText('Payee tx-1 — Invoice')).toBeNull());
    // Refusing a row does not pick it.
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));
    expect(onConfirm).toHaveBeenCalledWith(payable, {
      kind: 'full',
      payload: { linkedTransactionId: 'tx-2' },
    });
  });

  it('records a cash payment from a wallet in the bill currency', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    const { onConfirm } = renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'modeCash' }));

    // The only wallet in the bill's currency is preselected; the dollar one is not offered.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'wallet' })).toHaveTextContent('Till'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'wallet' }));
    expect(screen.queryByRole('option', { name: 'Dollars' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Till' }));

    // Paying out, so the income category is not offered either.
    fireEvent.click(screen.getByRole('button', { name: 'category' }));
    expect(screen.queryByRole('button', { name: 'Sales' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Services' }));

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(payable, {
      kind: 'full',
      payload: {
        payFromWalletId: 'wallet-eur',
        paidOn: localToday(),
        categoryId: 'cat-out',
      },
    });
  });

  it("offers system categories in the reader's language and books the chosen one by id", async () => {
    appLocale.current = 'ru';
    apiMocks.apiQuery.mockImplementation(async ({ url }: { url: string }) =>
      url === '/wallets'
        ? [walletItem({ id: 'wallet-eur', name: 'Till', currency: 'EUR' })]
        : [categoryItem({ id: 'cat-ads', name: 'Advertising', isSystem: true, source: 'system' })],
    );
    apiMocks.paymentCandidates.mockResolvedValue([]);
    const { onConfirm } = renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'modeCash' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'wallet' })).toHaveTextContent('Till'));
    fireEvent.click(screen.getByRole('button', { name: 'category' }));
    expect(screen.queryByRole('button', { name: 'Advertising' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Реклама' }));

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(payable, {
      kind: 'full',
      payload: {
        payFromWalletId: 'wallet-eur',
        paidOn: localToday(),
        categoryId: 'cat-ads',
      },
    });
  });

  it('sends what reached an account in another currency than the bill', async () => {
    apiMocks.apiQuery.mockImplementation(async ({ url }: { url: string }) =>
      url === '/wallets'
        ? [walletItem({ id: 'wallet-usd', name: 'Dollars', currency: 'USD' })]
        : url === '/exchange-rates'
          ? { from: 'EUR', to: 'USD', rate: 1.1, missing: false, stale: false, date: null, rateDate: null }
          : [categoryItem({ id: 'cat-out', name: 'Services' })],
    );
    apiMocks.paymentCandidates.mockResolvedValue([]);
    const { onConfirm } = renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'modeCash' }));
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'wallet' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Dollars · USD' }));
    const arrived = await screen.findByRole('spinbutton', { name: 'accountAmount' });
    await waitFor(() => expect(arrived).toHaveValue(132));
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(payable, {
      kind: 'full',
      payload: {
        payFromWalletId: 'wallet-usd',
        walletAmount: 132,
        paidOn: localToday(),
        categoryId: undefined,
      },
    });
  });

  it('asks where the money of a payment marked without it went, instead of for another payment', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    apiMocks.payments.mockResolvedValue([
      {
        id: 'payment-1',
        payableId: 'payable-1',
        amount: '120.00',
        feeAmount: '0.00',
        paidOn: '2026-10-16',
        transactionId: null,
        comment: null,
        createdAt: '2026-10-16T08:00:00.000Z',
      },
    ]);
    const { onConfirm } = renderDialog({ ...payable, paidAmount: '120.00', status: 'paid' } as Payable);

    expect(await screen.findByText('bookIntro')).toBeInTheDocument();
    expect(screen.getByText(/notInAccount/)).toBeInTheDocument();
    // Nothing is left to pay, and "just mark it" would leave the money nowhere again.
    expect(screen.queryByLabelText('amount', { selector: 'input' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'modePlain' })).toBeNull();

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'wallet' })).toHaveTextContent('Till'));
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ id: 'payable-1' }), {
      kind: 'book',
      paymentId: 'payment-1',
      payload: { payFromWalletId: 'wallet-eur', categoryId: undefined },
    });
  });

  it('booking a payment made on time asks nothing, whatever day it is booked', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    apiMocks.payments.mockResolvedValue([
      {
        id: 'payment-1',
        payableId: 'payable-1',
        amount: '120.00',
        feeAmount: '0.00',
        paidOn: '2026-10-16',
        transactionId: null,
        comment: null,
        createdAt: '2026-10-16T08:00:00.000Z',
      },
    ]);
    renderDialog({
      ...payable,
      dueDate: '2026-10-20',
      paidAmount: '120.00',
      status: 'paid',
    } as Payable);
    expect(await screen.findByText('bookIntro')).toBeInTheDocument();
    expect(screen.queryByText('question')).toBeNull();
  });

  it('books a sale paid in hand as cash kept in no wallet when no wallet has its currency', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    apiMocks.payments.mockResolvedValue([
      {
        id: 'payment-1',
        payableId: 'payable-1',
        amount: '3500.00',
        feeAmount: '0.00',
        paidOn: '2026-10-16',
        transactionId: null,
        comment: null,
        createdAt: '2026-10-16T08:00:00.000Z',
      },
    ]);
    const sale = {
      ...payable,
      direction: 'receivable',
      vendor: 'Mac Mini buyer',
      amount: '3500.00',
      paidAmount: '3500.00',
      currency: 'ils',
      status: 'paid',
    } as Payable;
    const { onConfirm } = renderDialog(sale);

    expect(await screen.findByText('bookIntro')).toBeInTheDocument();
    // No wallet in shekels: cash in hand is preselected, and the payment's own day stands.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'wallet' })).toHaveTextContent('inHand'));
    expect(screen.getByText('inHandHint')).toBeInTheDocument();
    expect(screen.queryByLabelText('paidOn')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ id: 'payable-1' }), {
      kind: 'book',
      paymentId: 'payment-1',
      payload: { inHand: true, categoryId: undefined },
    });
  });

  it('offers cash in hand beside the wallets and records a payment with it', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    const { onConfirm } = renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'modeCash' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'wallet' })).toHaveTextContent('Till'));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'wallet' }));
    fireEvent.click(screen.getByRole('option', { name: 'inHand' }));
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(payable, {
      kind: 'full',
      payload: { inHand: true, paidOn: localToday(), categoryId: undefined },
    });
  });

  it('falls back to a plain status change when nothing matches', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    const { onConfirm } = renderDialog();

    expect(await screen.findByText('plainHint')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(payable, { kind: 'full', payload: {} });
  });

  it('opens on the outstanding amount and records less than it as one payment', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([candidate('tx-1')]);
    const { onConfirm } = renderDialog();

    expect(await screen.findByText('Payee tx-1 — Invoice')).toBeInTheDocument();
    expect(amountField()).toHaveValue(120);

    fireEvent.change(amountField(), { target: { value: '50' } });
    expect(screen.getByText('partialHint')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(payable, {
      kind: 'payment',
      payload: { amount: 50, linkedTransactionId: 'tx-1' },
    });
  });

  it('opens a dinar bill on all three decimals and sends a part of it whole', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([candidate('tx-1')]);
    const bill = { ...payable, amount: '100.125', currency: 'KWD' } as Payable;
    const { onConfirm } = renderDialog(bill);

    expect(await screen.findByText('Payee tx-1 — Invoice')).toBeInTheDocument();
    expect(amountField()).toHaveValue(100.125);
    expect(amountField()).toHaveAttribute('step', '0.001');

    fireEvent.change(amountField(), { target: { value: '100.121' } });
    expect(screen.getByText('partialHint')).toBeInTheDocument();
    fireEvent.change(amountField(), { target: { value: '50.125' } });
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(bill, {
      kind: 'payment',
      payload: { amount: 50.125, linkedTransactionId: 'tx-1' },
    });
  });

  it('shows what is already paid and offers to take a payment back', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    apiMocks.payments.mockResolvedValue([
      { id: 'pay-1', payableId: 'payable-1', amount: '40.00', feeAmount: '0.00', paidOn: '2026-09-28' },
    ]);
    const partlyPaid = { ...payable, paidAmount: '40.00', status: 'partially_paid' } as Payable;
    const { onConfirm, onRemovePayment } = renderDialog(partlyPaid);

    // The form opens on the rest of the bill, not on its whole amount.
    expect(await screen.findByText('paymentsTitle')).toBeInTheDocument();
    await waitFor(() => expect(amountField()).toHaveValue(80));

    fireEvent.click(screen.getByRole('button', { name: 'removePayment' }));
    expect(onRemovePayment).toHaveBeenCalledWith(partlyPaid, 'pay-1');

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));
    expect(onConfirm).toHaveBeenCalledWith(partlyPaid, { kind: 'full', payload: {} });
  });

  it('stays open and keeps the payment list as it is while a payment is saving', async () => {
    apiMocks.paymentCandidates.mockResolvedValue([]);
    apiMocks.payments.mockResolvedValue([
      {
        id: 'payment-1',
        payableId: 'payable-1',
        amount: '40.00',
        feeAmount: '0.00',
        paidOn: '2026-10-16',
        transactionId: 'tx-1',
        comment: null,
        createdAt: '2026-10-16T08:00:00.000Z',
      },
    ]);
    const onClose = vi.fn();
    const onRemovePayment = vi.fn();
    renderWithQuery(
      <MarkPaidDialog
        payable={{ ...payable, paidAmount: '40.00', status: 'partially_paid' } as Payable}
        submitting
        onClose={onClose}
        onConfirm={vi.fn()}
        onRemovePayment={onRemovePayment}
      />,
    );

    const remove = await screen.findByRole('button', { name: 'removePayment' });
    expect(remove).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
