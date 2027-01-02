import type React from 'react';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatAmountLimit } from '@/app/lib/amount-limit';
import { maxAmountFor } from '@/app/lib/contracts/money/minor';
import { moneySign } from '@/app/lib/format-money';
import {
  computeManualAmountFontSize,
  isManualAmountTooLarge,
  type ManualExpenseDraft,
  sanitizeManualAmountInput,
} from '@/app/lib/statement-expense-drawer';
import { readTypedMoney } from '@/app/lib/typed-money';

/**
 * The amount step's big figure: currency and number centred together, the whole row a tap target.
 * The currency sign is the one the details step shows, where the app language writes it:
 * "€ 12" in English, "12 €" in German, "12 $CA" in French.
 */
export function ExpenseAmountRow({
  inputRef,
  draft,
  onChange,
}: {
  inputRef: React.Ref<HTMLInputElement>;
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
          formatAmountLimit(maxAmountFor(currency), currency, locale),
        )
      : null;
  const { sign: symbol, after } = moneySign(currency, locale);
  const fontSize = computeManualAmountFontSize(value, symbol);
  const figure = { lineHeight: 1, fontWeight: 500, color: 'var(--foreground)', fontSize };
  const sign = <span style={{ ...figure, flexShrink: 0 }}>{symbol}</span>;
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
        {!after && sign}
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
        {after && sign}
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
