'use client';

import MuiButton from '@mui/material/Button';
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft } from '@/app/components/icons';
import { CurrencyDrawer } from '@/app/components/receipts/components/CurrencyDrawer';
import { TagPicker } from '@/app/components/tags/TagPicker';
import { DrawerShell } from '@/app/components/ui/drawer-shell';
import { FORM_CONTROL_SX, Input } from '@/app/components/ui/input';
import { Select } from '@/app/components/ui/select';
import { useCurrencyPickerState } from '@/app/hooks/useCurrencyPickerState';
import { FALLBACK_CURRENCY } from '@/app/lib/currency';
import type {
  CreatePayableInput,
  Payable,
  PayableDirection,
  PayableSource,
  PayableStatus,
  UpdatePayableInput,
} from '@/app/lib/payables-api';
import { useBookingDrafts } from './hooks/useBookingDrafts';
import { usePaidNow } from './hooks/usePaidNow';
import { amountMissing } from './MarkPaidFields';
import { PaidNowFields } from './PaidNowFields';
import { PayableScheduleFields } from './PayableScheduleFields';
import { type Booking, PaymentAccounts } from './PaymentAccounts';
import {
  type PayableFormState,
  repeatIsComplete,
  toFormState,
  toPayload,
} from './payable-form-state';

interface CreatePayableDrawerProps {
  open: boolean;
  payable?: Payable | null;
  /** Which side of the ledger a new entry is on; picks the categories of its payment. */
  direction?: PayableDirection;
  initialValues?: CreatePayableInput | null;
  /** Currency preselected for new entries; the workspace currency. */
  defaultCurrency?: string;
  saving?: boolean;
  onClose: () => void;
  onSubmit: (
    payload: CreatePayableInput | UpdatePayableInput,
    /** The accounts chosen or changed for payments already recorded. */
    bookings?: Booking[],
  ) => Promise<void>;
  labels: {
    createTitle: string;
    editTitle: string;
    vendor: string;
    amount: string;
    currency: string;
    dueDate: string;
    source: string;
    status: string;
    comment: string;
    save: string;
    saving: string;
    cancel: string;
    sourceOptions: Record<PayableSource, string>;
    /** `partially_paid` is derived from the payments, so it is never offered here. */
    statusOptions: Record<Exclude<PayableStatus, 'partially_paid'>, string>;
  };
}

export function CreatePayableDrawer({
  open,
  payable,
  direction = 'payable',
  initialValues,
  defaultCurrency = FALLBACK_CURRENCY,
  saving,
  onClose,
  onSubmit,
  labels,
}: CreatePayableDrawerProps): React.JSX.Element {
  const [form, setForm] = useState<PayableFormState>(() =>
    toFormState(payable, initialValues, defaultCurrency),
  );
  const { bookings, incomplete, onDraft, reset } = useBookingDrafts();
  // A new entry may be money that has already moved; an edit keeps recording it through Mark paid.
  const paidNow = !payable && form.status === 'paid';
  const { cash, setCash, account, accountAmount, ...paid } = usePaidNow({
    currency: form.currency || defaultCurrency,
    direction,
    amount: Number(form.amount),
    enabled: open && paidNow,
  });
  const currencyPicker = useCurrencyPickerState(form.currency || defaultCurrency);
  const {
    currencyDrawerOpen,
    setCurrencyDrawerOpen,
    currencySearch,
    setCurrencySearch,
    selectedCurrencyItem,
    selectedMatchesSearch,
    currencyQuery,
    recentCurrencyItems,
    allCurrencyItems,
    pushRecentCurrency,
  } = currencyPicker;

  useEffect(() => {
    if (!open) {
      setCurrencyDrawerOpen(false);
      setCurrencySearch('');
      return;
    }
    setForm(toFormState(payable, initialValues, defaultCurrency));
    paid.reset();
    reset();
  }, [
    defaultCurrency,
    initialValues,
    open,
    payable,
    reset,
    paid.reset,
    setCurrencyDrawerOpen,
    setCurrencySearch,
  ]);

  const canSubmit = useMemo(
    () =>
      form.vendor.trim().length > 0 &&
      Number(form.amount) > 0 &&
      (!paidNow || (account !== null && !amountMissing(accountAmount.value))) &&
      !incomplete &&
      repeatIsComplete(form, payable),
    [account, accountAmount.value, form, incomplete, paidNow, payable],
  );

  const handleSubmit = async (): Promise<void> => {
    if (!canSubmit) {
      return;
    }

    const settled =
      paidNow && account ? { account, accountAmount: accountAmount.value, cash } : null;
    const payload = toPayload(form, payable, defaultCurrency, settled);
    await (bookings.length > 0 ? onSubmit(payload, bookings) : onSubmit(payload));
  };

  const handleSelectCurrency = (code: string): void => {
    setForm(prev => ({ ...prev, currency: code }));
    pushRecentCurrency(code);
  };

  return (
    <>
      <DrawerShell
        isOpen={open}
        onClose={onClose}
        position="right"
        width="lg"
        showCloseButton={false}
        sx={{
          maxWidth: '100%',
          borderLeft: 0,
          '@media (min-width:600px)': { maxWidth: 512 },
        }}
        title={
          <div className="seneca-payable-drawer__title-wrap">
            <button
              type="button"
              onClick={onClose}
              className="seneca-payable-drawer__back-btn"
              aria-label={labels.cancel}
            >
              <ChevronLeft size={20} />
            </button>
            <span style={{ fontSize: 18, fontWeight: 500, color: 'var(--foreground)' }}>
              {payable ? labels.editTitle : labels.createTitle}
            </span>
          </div>
        }
      >
        <div className="seneca-payable-drawer__body seneca-payable-drawer__body--even">
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="seneca-payable-drawer__field-group">
              <label className="seneca-payable-drawer__field-label" htmlFor="payable-vendor">
                {labels.vendor}
              </label>
              <Input
                id="payable-vendor"
                value={form.vendor}
                onChange={event => setForm(prev => ({ ...prev, vendor: event.target.value }))}
              />
            </div>

            <div className="seneca-payable-drawer__2col">
              <div className="seneca-payable-drawer__field-group">
                <label className="seneca-payable-drawer__field-label" htmlFor="payable-amount">
                  {labels.amount}
                </label>
                <Input
                  id="payable-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.amount}
                  onChange={event => setForm(prev => ({ ...prev, amount: event.target.value }))}
                />
              </div>
              <div className="seneca-payable-drawer__field-group">
                <label className="seneca-payable-drawer__field-label" htmlFor="payable-currency">
                  {labels.currency}
                </label>
                <button
                  id="payable-currency"
                  type="button"
                  className="seneca-payable-drawer__currency-trigger"
                  onClick={() => setCurrencyDrawerOpen(true)}
                  aria-label={labels.currency}
                >
                  {form.currency}
                </button>
              </div>
            </div>

            <PayableScheduleFields
              form={form}
              setForm={setForm}
              payable={payable}
              labels={labels}
            />

            <div className="seneca-payable-drawer__field-group">
              <label className="seneca-payable-drawer__field-label" htmlFor="payable-status">
                {labels.status}
              </label>
              <Select
                fullWidth
                id="payable-status"
                sx={FORM_CONTROL_SX}
                value={form.status}
                onChange={value => setForm(prev => ({ ...prev, status: value as PayableStatus }))}
                // Paid comes from recording the payment, which books the money: a new bill
                // asks for it below, and an edit cannot make an open bill paid, only keep
                // a paid one so.
                options={Object.entries(labels.statusOptions)
                  .filter(([value]) => value !== 'paid' || !payable || payable.status === 'paid')
                  .map(([value, label]) => ({ value, label }))}
              />
            </div>

            {paidNow && (
              <PaidNowFields
                wallets={paid.options.wallets}
                categories={paid.options.categories}
                account={account}
                value={cash}
                onChange={setCash}
                billCurrency={form.currency || defaultCurrency}
                amount={accountAmount}
              />
            )}

            {/* In the currency the entry is being saved in, or a typed amount would be dropped. */}
            {payable && (
              <PaymentAccounts
                payable={{ ...payable, currency: form.currency }}
                onDraft={onDraft}
              />
            )}

            <div className="seneca-payable-drawer__field-group">
              <label className="seneca-payable-drawer__field-label" htmlFor="payable-comment">
                {labels.comment}
              </label>
              <textarea
                id="payable-comment"
                value={form.comment}
                onChange={event => setForm(prev => ({ ...prev, comment: event.target.value }))}
                className="seneca-payable-drawer__textarea"
              />
            </div>

            <TagPicker
              sharedOnly
              value={form.tags}
              onChange={tags => setForm(prev => ({ ...prev, tags }))}
            />
          </div>

          <div className="seneca-payable-drawer__footer">
            <MuiButton variant="outlined" onClick={onClose}>
              {labels.cancel}
            </MuiButton>
            <MuiButton
              variant="contained"
              onClick={() => void handleSubmit()}
              disabled={!canSubmit || saving}
            >
              {saving ? labels.saving : labels.save}
            </MuiButton>
          </div>
        </div>
      </DrawerShell>

      <CurrencyDrawer
        isOpen={open && currencyDrawerOpen}
        onClose={() => setCurrencyDrawerOpen(false)}
        currencySearch={currencySearch}
        setCurrencySearch={setCurrencySearch}
        selectedCurrencyItem={selectedCurrencyItem}
        selectedMatchesSearch={selectedMatchesSearch}
        currencyQuery={currencyQuery}
        recentCurrencyItems={recentCurrencyItems}
        allCurrencyItems={allCurrencyItems}
        handleSelectCurrency={handleSelectCurrency}
        zIndex={1400}
      />
    </>
  );
}
