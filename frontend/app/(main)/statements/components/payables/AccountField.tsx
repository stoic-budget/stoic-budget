'use client';

import Alert from '@mui/material/Alert';
import { FORM_CONTROL_SX, Input } from '@/app/components/ui/input';
import { Select } from '@/app/components/ui/select';
import { useIntlayer } from '@/app/i18n';
import type { AccountAmount } from './hooks/useAccountAmount';
import { IN_HAND, type WalletOption } from './MarkPaidFields';

/** Which account the money is on, and, for one in another currency, how much of it. */
export function AccountField({
  id,
  label,
  wallets,
  billCurrency,
  value,
  onChange,
  amount,
  unsetLabel,
}: {
  id: string;
  label: string;
  wallets: WalletOption[];
  billCurrency: string;
  value: string;
  onChange: (walletId: string) => void;
  amount: AccountAmount;
  /** Offers "no account" as the first choice, for money not booked yet. */
  unsetLabel?: string;
}): React.JSX.Element {
  const t = useIntlayer('payablesUnbooked');
  const currency = billCurrency.toUpperCase();
  return (
    <>
      <div className="seneca-payable-drawer__field-group">
        <label className="seneca-payable-drawer__field-label" id={`${id}-label`} htmlFor={id}>
          {label}
        </label>
        <Select
          fullWidth
          id={id}
          labelId={`${id}-label`}
          sx={FORM_CONTROL_SX}
          value={value}
          options={[
            ...(unsetLabel ? [{ value: '', label: unsetLabel }] : []),
            ...wallets.map(wallet => ({
              value: wallet.id,
              label:
                wallet.currency.toUpperCase() === currency
                  ? wallet.name
                  : `${wallet.name} · ${wallet.currency.toUpperCase()}`,
            })),
            { value: IN_HAND, label: t.inHand.value },
          ]}
          onChange={onChange}
        />
      </div>
      {amount.currency && (
        <div className="seneca-payable-drawer__field-group">
          <label className="seneca-payable-drawer__field-label" htmlFor={`${id}-amount`}>
            {t.accountAmount.value.replace('{currency}', amount.currency)}
          </label>
          <Input
            id={`${id}-amount`}
            type="number"
            min="0"
            step="any"
            value={amount.text}
            aria-describedby={`${id}-amount-warning`}
            onChange={event => amount.setText(event.target.value)}
          />
          {/* A statement row is matched to this one by the exact amount only. */}
          <Alert severity="warning" id={`${id}-amount-warning`}>
            {t.estimateWarning.value}
          </Alert>
        </div>
      )}
    </>
  );
}
