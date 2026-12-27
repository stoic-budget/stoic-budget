import type React from 'react';
import { useIntlayer, useLocale } from '@/app/i18n';
import { maxAmountFor } from '@/app/lib/contracts/money/minor';
import { formatMoney } from '@/app/lib/format-money';
import {
  isManualAmountTooLarge,
  type ManualExpenseDraft,
  sanitizeManualAmountInput,
} from '@/app/lib/statement-expense-drawer';
import { readTypedMoney } from '@/app/lib/typed-money';

/** The amount step's big figure: currency and number centred together, the whole row a tap target. */
export function ExpenseAmountRow({
  inputRef,
  symbol,
  fontSize,
  draft,
  onChange,
}: {
  inputRef: React.Ref<HTMLInputElement>;
  symbol: string;
  fontSize: number | string;
  draft: Pick<ManualExpenseDraft, 'amount' | 'currency'>;
  onChange: (value: string) => void;
}): React.JSX.Element {
  const t = useIntlayer('accountBalanceCheck');
  const drawerText = useIntlayer('statementsCreateExpenseDrawer');
  const { locale } = useLocale();
  const { amount: value, currency } = draft;
  const unreadable = value.trim() !== '' && readTypedMoney(value, currency) === null;
  // Past what the server takes (#1725): said here, before "Next", with the limit in this currency.
  const tooLarge = isManualAmountTooLarge(value, currency);
  const error = unreadable
    ? t.invalidAmount.value
    : tooLarge
      ? drawerText.amountTooLarge.value.replace('{max}', () =>
          formatMoney(maxAmountFor(currency), currency, locale, { fractionDigits: 0 }),
        )
      : null;
  const figure = { lineHeight: 1, fontWeight: 500, color: 'var(--foreground)', fontSize };
  return (
    <>
      <label
        htmlFor="expense-manual-amount"
        style={{
          display: 'flex',
          height: 96,
          width: '100%',
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        <span style={{ ...figure, flexShrink: 0 }}>{symbol}</span>
        <input
          ref={inputRef}
          // biome-ignore lint/a11y/noAutofocus: amount is the step's sole input; drawer opens for typing
          autoFocus
          id="expense-manual-amount"
          // Without it the name would be the wrapping label's content, symbol and all.
          aria-labelledby="expense-amount-label"
          inputMode="decimal"
          value={value}
          aria-invalid={error !== null}
          aria-describedby={error ? 'expense-manual-amount-error' : undefined}
          onChange={event => onChange(sanitizeManualAmountInput(event.target.value))}
          placeholder="0"
          style={{
            ...figure,
            minWidth: 0,
            width: `${value.length || 1}.2ch`,
            color: error ? 'var(--destructive)' : figure.color,
            maxWidth: '100%',
            border: 0,
            outline: 'none',
            background: 'transparent',
            padding: 0,
            fontFamily: 'inherit',
          }}
        />
      </label>
      {error && (
        <p
          id="expense-manual-amount-error"
          role="alert"
          className="seneca-expense-drawer__error"
          style={{ textAlign: 'center' }}
        >
          {error}
        </p>
      )}
    </>
  );
}
