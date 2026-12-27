'use client';

import Alert from '@mui/material/Alert';
import { useEffect, useState } from 'react';
import { CategoryPickerField } from '@/app/components/categories/CategoryPickerField';
import type { Category } from '@/app/components/transactions/types';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import type { BookPayablePaymentInput, Payable, PayablePayment } from '@/app/lib/payables-api';
import { AccountField } from './AccountField';
import { useAccountAmount } from './hooks/useAccountAmount';
import { useCashPaymentOptions } from './hooks/useCashPaymentOptions';
import { usePayablePayments } from './hooks/usePayablePayments';
import { amountMissing, cashSource, IN_HAND, type WalletOption } from './MarkPaidFields';

export type Booking = { paymentId: string; payload: BookPayablePaymentInput };
/** Per payment: what to book, 'incomplete' while an amount is missing, null when left as it was. */
export type BookingDrafts = Record<string, Booking | 'incomplete' | null>;

/** The account of each payment already recorded, to choose or to change while editing. */
export function PaymentAccounts({
  payable,
  onDraft,
}: {
  payable: Payable;
  onDraft: (paymentId: string, draft: BookingDrafts[string]) => void;
}): React.JSX.Element | null {
  const payments = usePayablePayments(payable.id);
  const options = useCashPaymentOptions({
    currency: payable.currency,
    direction: payable.direction,
  });
  // A loan's payments are transfers into the loan account: they are undone and recorded again.
  if (payable.loanWalletId) return null;
  return (
    <>
      {payments.map(payment => (
        <PaymentAccountRow
          key={payment.id}
          payable={payable}
          payment={payment}
          several={payments.length > 1}
          // A payment already on a closed account still shows it.
          wallets={[
            ...options.wallets,
            ...options.allWallets.filter(
              wallet => wallet.isActive === false && wallet.id === payment.walletId,
            ),
          ]}
          categories={options.categories}
          onDraft={onDraft}
        />
      ))}
    </>
  );
}

function PaymentAccountRow({
  payable,
  payment,
  several,
  wallets,
  categories,
  onDraft,
}: {
  payable: Payable;
  payment: PayablePayment;
  several: boolean;
  wallets: WalletOption[];
  categories: Category[];
  onDraft: (paymentId: string, draft: BookingDrafts[string]) => void;
}): React.JSX.Element {
  const t = useIntlayer('payablesUnbooked');
  const accountText = useIntlayer('statementsCreateExpenseDrawer');
  const categoryText = useIntlayer('payableMarkPaid');
  const { locale } = useLocale();
  const current = payment.transactionId ? (payment.walletId ?? IN_HAND) : '';
  const [picked, setPicked] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const walletId = picked ?? current;
  const amount = useAccountAmount({
    wallet: wallets.find(wallet => wallet.id === walletId),
    billCurrency: payable.currency,
    net: Number(payment.amount) - Number(payment.feeAmount),
    date: payment.paidOn,
    booked:
      payment.accountCurrency && payment.accountAmount
        ? { currency: payment.accountCurrency, amount: String(Number(payment.accountAmount)) }
        : undefined,
  });

  // A bank row's account is its statement's: not something to choose here.
  const fromBank = Boolean(payment.transactionId) && !payment.ownTransaction;
  // Only what the person did: an account whose currency was changed since must not rebook it.
  const corrected = amount.edited && amount.value !== Number(payment.accountAmount ?? Number.NaN);
  const changed =
    !fromBank && walletId !== '' && (walletId !== current || (current !== '' && corrected));
  const value = amount.value;

  useEffect(() => {
    if (!changed) onDraft(payment.id, null);
    else if (amountMissing(value)) onDraft(payment.id, 'incomplete');
    else
      onDraft(payment.id, {
        paymentId: payment.id,
        payload: { ...cashSource(walletId, value), categoryId: categoryId || undefined },
      });
  }, [changed, value, walletId, categoryId, payment.id, onDraft]);

  const label = several
    ? `${accountText.account.value} · ${payment.paidOn} · ${formatMoney(Number(payment.amount), payable.currency, locale)}`
    : accountText.account.value;

  if (fromBank) {
    return <Alert severity="info">{t.fromBankRow.value}</Alert>;
  }
  return (
    <>
      <AccountField
        id={`payable-payment-account-${payment.id}`}
        label={label}
        wallets={wallets}
        billCurrency={payable.currency}
        value={walletId}
        onChange={setPicked}
        amount={amount}
        unsetLabel={payment.transactionId ? undefined : t.notInAccount.value}
      />
      {!payment.transactionId && walletId !== '' && (
        <div className="seneca-payable-drawer__field-group">
          <label
            className="seneca-payable-drawer__field-label"
            htmlFor={`payable-payment-category-${payment.id}`}
          >
            {categoryText.category.value}
          </label>
          <CategoryPickerField
            id={`payable-payment-category-${payment.id}`}
            ariaLabel={categoryText.category.value}
            value={categoryId}
            categories={categories}
            placeholder={categoryText.noCategory.value}
            clearLabel={categoryText.noCategory.value}
            onChange={setCategoryId}
          />
        </div>
      )}
    </>
  );
}
