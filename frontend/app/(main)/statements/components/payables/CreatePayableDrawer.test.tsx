// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payable, PayableStatus } from '@/app/lib/payables-api';
import { categoryItem, payableRow, walletItem } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { CreatePayableDrawer } from './CreatePayableDrawer';
import { localToday } from '@/app/lib/local-today';

const apiMocks = vi.hoisted(() => ({ apiQuery: vi.fn() }));
const apiClientMock = vi.hoisted(() => ({ payments: vi.fn(async (): Promise<unknown[]> => []) }));
vi.mock('@/app/lib/payables-api', () => ({
  payablesApi: { payments: apiClientMock.payments },
}));

vi.mock('@/app/lib/query-fn', () => ({ apiQuery: apiMocks.apiQuery }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'workspace-1' }));
// One object for every render: the drawer's reset effect depends on these setters.
const currencyPicker = vi.hoisted(() => ({
  currencyDrawerOpen: false,
  setCurrencyDrawerOpen: () => undefined,
  currencySearch: '',
  setCurrencySearch: () => undefined,
  selectedMatchesSearch: false,
  currencyQuery: '',
  recentCurrencyItems: [],
  allCurrencyItems: [],
  pushRecentCurrency: () => undefined,
}));
vi.mock('@/app/hooks/useCurrencyPickerState', () => ({
  useCurrencyPickerState: () => currencyPicker,
}));
const picker = vi.hoisted(() => ({ select: (_code: string): void => undefined }));
vi.mock('@/app/components/receipts/components/CurrencyDrawer', () => ({
  CurrencyDrawer: (props: { handleSelectCurrency: (code: string) => void }) => {
    picker.select = props.handleSelectCurrency;
    return null;
  },
}));
vi.mock('@/app/components/tags/TagPicker', () => ({ TagPicker: () => null }));

const label = (key: string): { value: string } =>
  new Proxy({ value: key } as Record<string, unknown>, {
    get: (target, prop) =>
      prop === Symbol.toPrimitive
        ? () => key
        : prop in target
          ? target[prop as string]
          : label(String(prop)),
  }) as { value: string };
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_target, key) => label(String(key)) }) as Record<
      string,
      { value: string }
    >,
  useLocale: () => ({ locale: 'en' }),
}));

const labels = {
  createTitle: 'Create',
  editTitle: 'Edit',
  vendor: 'Vendor',
  amount: 'Amount',
  currency: 'Currency',
  dueDate: 'Due date',
  source: 'Source',
  status: 'Status',
  comment: 'Comment',
  save: 'Save',
  saving: 'Saving',
  cancel: 'Cancel',
  sourceOptions: { manual: 'Manual', invoice: 'Invoice', statement: 'Statement' },
  statusOptions: {
    to_pay: 'To receive',
    scheduled: 'Scheduled',
    paid: 'Received',
    overdue: 'Overdue',
    archived: 'Archived',
  },
};

const renderDrawer = (props: { payable?: Payable; currency?: string } = {}) => {
  const onSubmit = vi.fn(async () => undefined);
  renderWithQuery(
    <CreatePayableDrawer
      open
      payable={props.payable}
      direction="receivable"
      defaultCurrency={props.currency ?? 'EUR'}
      onClose={vi.fn()}
      onSubmit={onSubmit}
      labels={labels}
    />,
  );
  return onSubmit;
};

const fillIn = (vendor: string, amount: string) => {
  fireEvent.change(screen.getByLabelText('Vendor'), { target: { value: vendor } });
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } });
};

// The status field has its label through `htmlFor` only, so it is found by its id.
const statusField = () => document.getElementById('payable-status') as HTMLElement;

const settle = async () => {
  fireEvent.mouseDown(statusField());
  fireEvent.click(within(await screen.findByRole('listbox')).getByText('Received'));
};

const accountBox = () => screen.getByRole('combobox', { name: 'account' });

const pickAccount = async (name: string) => {
  await waitFor(() => expect(accountBox()).toBeInTheDocument());
  fireEvent.mouseDown(accountBox());
  fireEvent.click(within(await screen.findByRole('listbox')).getByText(name));
};

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('CreatePayableDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiClientMock.payments.mockResolvedValue([]);
    apiMocks.apiQuery.mockImplementation(async ({ url }: { url: string }) =>
      url === '/wallets'
        ? [
            walletItem({ id: 'wallet-usd', name: 'Dollars', currency: 'USD' }),
            walletItem({ id: 'wallet-eur', name: 'Till', currency: 'EUR' }),
            walletItem({ id: 'wallet-eur-2', name: 'Savings', currency: 'EUR' }),
          ]
        : url === '/exchange-rates'
          ? { from: 'EUR', to: 'USD', rate: 1.1, missing: false, stale: false, date: null, rateDate: null }
          : [categoryItem({ id: 'cat-in', name: 'Sales', type: 'income' })],
    );
  });

  it('asks for no account while the money has not moved, and sends no payment', async () => {
    const onSubmit = renderDrawer();
    fillIn('Client One', '250');

    expect(screen.queryByRole('combobox', { name: 'account' })).not.toBeInTheDocument();
    expect(apiMocks.apiQuery).not.toHaveBeenCalled();
    save();

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const [payload] = onSubmit.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(payload).toMatchObject({ vendor: 'Client One', amount: 250, status: 'to_pay' });
    expect(payload).not.toHaveProperty('payment');
  });

  it('offers the accounts once it is settled, the entry currency first, and sends the chosen one', async () => {
    const onSubmit = renderDrawer();
    fillIn('Client One', '250');
    await settle();

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'account' })).toHaveTextContent('Till'),
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'account' }));
    const list = within(await screen.findByRole('listbox'));
    expect(list.getAllByRole('option').map(option => option.textContent)).toEqual([
      'Till',
      'Savings',
      'Dollars · USD',
      'inHand',
    ]);
    fireEvent.click(list.getByText('Savings'));
    save();

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const today = localToday();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'paid',
        // No due date of its own: it goes by the day it was paid.
        dueDate: today,
        payment: { payFromWalletId: 'wallet-eur-2', paidOn: today, categoryId: undefined },
      }),
    );
  });

  it('falls back to cash in hand when no account has the currency', async () => {
    const onSubmit = renderDrawer({ currency: 'GBP' });
    fillIn('Client One', '250');
    await settle();

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'account' })).toHaveTextContent('inHand'),
    );
    expect(screen.getByText('inHandHint')).toBeInTheDocument();
    save();

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ payment: expect.objectContaining({ inHand: true }) }),
    );
  });

  it('asks what reached an account in another currency, filled from that day rate', async () => {
    const onSubmit = renderDrawer();
    fillIn('Client One', '250');
    await settle();
    await pickAccount('Dollars · USD');

    const arrived = await screen.findByRole('spinbutton', { name: 'accountAmount' });
    await waitFor(() => expect(arrived).toHaveValue(275));
    fireEvent.change(arrived, { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(arrived, { target: { value: '271.4' } });
    save();

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        payment: expect.objectContaining({ payFromWalletId: 'wallet-usd', walletAmount: 271.4 }),
      }),
    );
    // The person is told what a figure other than the bank's costs.
    expect(screen.getByText('estimateWarning')).toBeInTheDocument();
  });

  it('drops a typed account amount once the entry amount changes', async () => {
    renderDrawer();
    fillIn('Client One', '250');
    await settle();
    await pickAccount('Dollars · USD');
    const arrived = await screen.findByRole('spinbutton', { name: 'accountAmount' });
    fireEvent.change(arrived, { target: { value: '999' } });

    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '10' } });

    await waitFor(() => expect(arrived).toHaveValue(11));
  });

  describe('editing money already received', () => {
    const paid = {
      id: 'payable-1',
      vendor: 'Client One',
      amount: '250.00',
      currency: 'EUR',
      status: 'paid' as PayableStatus,
    } as Payable;

    const payment = (fields: Record<string, unknown>) => {
      apiClientMock.payments.mockResolvedValue([
        { id: 'payment-1', amount: '250.00', feeAmount: '0', paidOn: '2026-01-05', ...fields },
      ]);
    };

    it('puts money that is in no account on the chosen one', async () => {
      payment({ transactionId: null });
      const onSubmit = renderDrawer({ payable: paid });

      await waitFor(() => expect(accountBox()).toHaveTextContent('notInAccount'));
      await pickAccount('Savings');
      save();

      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit).toHaveBeenCalledWith(expect.anything(), [
        {
          paymentId: 'payment-1',
          payload: { payFromWalletId: 'wallet-eur-2', categoryId: undefined },
        },
      ]);
    });

    it('shows the account of a booked payment and sends nothing while it stays', async () => {
      payment({
        transactionId: 'tx-1',
        ownTransaction: true,
        walletId: 'wallet-eur',
        accountAmount: '250.00',
        accountCurrency: 'EUR',
      });
      const onSubmit = renderDrawer({ payable: paid });

      await waitFor(() => expect(accountBox()).toHaveTextContent('Till'));
      save();

      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit.mock.calls[0]).toHaveLength(1);
    });

    it('books nothing on an unrelated save when the account changed currency since', async () => {
      payment({
        transactionId: 'row-1',
        ownTransaction: true,
        walletId: 'wallet-usd',
        accountAmount: '250.00',
        accountCurrency: 'EUR',
      });
      const onSubmit = renderDrawer({ payable: paid });

      const arrived = await screen.findByRole('spinbutton', { name: 'accountAmount' });
      await waitFor(() => expect(arrived).toHaveValue(275));
      save();

      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit.mock.calls[0]).toHaveLength(1);
    });

    it('asks no second amount for an account in the currency the entry is changed to', async () => {
      payment({
        transactionId: 'tx-1',
        ownTransaction: true,
        walletId: 'wallet-eur',
        accountAmount: '250.00',
        accountCurrency: 'EUR',
      });
      const onSubmit = renderDrawer({ payable: paid });
      await waitFor(() => expect(accountBox()).toHaveTextContent('Till'));

      act(() => picker.select('USD'));
      await pickAccount('Dollars');

      expect(screen.queryByRole('spinbutton', { name: 'accountAmount' })).not.toBeInTheDocument();
      save();
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ currency: 'USD' }), [
        { paymentId: 'payment-1', payload: { payFromWalletId: 'wallet-usd' } },
      ]);
    });

    it('offers no account to change for money on a bank row', async () => {
      payment({ transactionId: 'tx-1', ownTransaction: false });
      renderDrawer({ payable: paid });

      expect(await screen.findByText('fromBankRow')).toBeInTheDocument();
      expect(screen.queryByRole('combobox', { name: /account/ })).not.toBeInTheDocument();
    });
  });

  it('does not let an edit turn an open bill paid', async () => {
    renderDrawer({
      payable: {
        id: 'payable-1',
        vendor: 'Client One',
        amount: '250.00',
        currency: 'EUR',
        status: 'to_pay' as PayableStatus,
      } as Payable,
    });

    fireEvent.mouseDown(statusField());
    expect(within(await screen.findByRole('listbox')).queryByText('Received')).not.toBeInTheDocument();
  });

  it('keeps the rule of a repeating bill, and ends it when set to not repeat', async () => {
    const rule = {
      frequency: 'monthly',
      interval: 1,
      startDate: '2026-01-31',
      monthDay: 31,
    } as const;
    // The April occurrence, clamped to the 30th: saving it must keep the series on the 31st.
    const onSubmit = renderDrawer({
      payable: payableRow({
        id: 'p1',
        vendor: 'ACME Rent',
        amount: '900.00',
        currency: 'EUR',
        dueDate: '2026-04-30',
        seriesId: 'p1',
        occurrenceDate: '2026-04-30',
        recurrence: rule,
        remindDaysBefore: 5,
      }) as Payable,
    });
    expect(document.getElementById('payable-interval')).toHaveValue(1);
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({ recurrence: rule, remindDaysBefore: 5 }),
    );

    fireEvent.mouseDown(document.getElementById('payable-repeat') as HTMLElement);
    fireEvent.click(within(await screen.findByRole('listbox')).getByText('never'));
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ recurrence: null }));
  });
});
