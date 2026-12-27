'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CustomDatePicker from '@/app/components/CustomDatePicker';
import { CategoryPickerField } from '@/app/components/categories/CategoryPickerField';
import { Trash2 } from '@/app/components/icons';
import type { Category } from '@/app/components/transactions/types';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { amountScaleOf } from '@/app/lib/currency';
import { formatMoney } from '@/app/lib/format-money';
import { localToday } from '@/app/lib/local-today';
import type { PayablePayment, PaymentCandidate } from '@/app/lib/payables-api';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { AccountField } from './AccountField';
import type { AccountAmount } from './hooks/useAccountAmount';
import { halfUnitOf } from './payables-utils';
import { RejectButton } from './RejectButton';

export type WalletOption = { id: string; name: string; currency: string; isActive?: boolean };

export const today = (): string => localToday();

/** The transactions that may have settled the bill, one to pick. */
export function CandidateList(props: {
  candidates: PaymentCandidate[];
  loading: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
  /** "Not this payment": the row is never proposed for this bill again. */
  onReject?: (id: string) => void;
  locale: string;
}): React.JSX.Element {
  const t = useIntlayer('payableMarkPaid');
  if (props.loading) {
    return <Typography variant="body2">{t.loading.value}</Typography>;
  }
  if (props.candidates.length === 0) {
    return <Alert severity="info">{t.noCandidates.value}</Alert>;
  }
  return (
    <Box>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
        {t.matchHint.value}
      </Typography>
      <RadioGroup
        value={props.selected ?? ''}
        onChange={event => props.onSelect(event.target.value)}
      >
        {props.candidates.map(candidate => (
          <div key={candidate.id}>
            <FormControlLabel
              value={candidate.id}
              control={<Radio size="small" />}
              // The label is a block of its own; the default <p> wrapper cannot hold it.
              disableTypography
              sx={{ alignItems: 'flex-start', mb: 1, minWidth: 0 }}
              label={<CandidateLabel candidate={candidate} locale={props.locale} />}
            />
            {props.onReject && (
              <RejectButton indented id={candidate.id} onReject={props.onReject} />
            )}
          </div>
        ))}
      </RadioGroup>
    </Box>
  );
}

function CandidateLabel(props: { candidate: PaymentCandidate; locale: string }): React.JSX.Element {
  const t = useIntlayer('payableMarkPaid');
  const payeeName = usePayeeName();
  const { candidate } = props;
  return (
    <Box sx={{ minWidth: 0 }}>
      {/* A div, not a p: the chip inside it renders a div. */}
      <Typography
        component="div"
        variant="body2"
        sx={{
          fontWeight: 500,
          overflowWrap: 'anywhere',
        }}
      >
        {candidate.transactionDate} ·{' '}
        <PrivateAmount>
          {formatMoney(Number(candidate.amount), candidate.currency, props.locale)}
        </PrivateAmount>
        {candidate.vendorMatch && <Chip size="small" label={t.vendorMatch.value} sx={{ ml: 1 }} />}
      </Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
        {payeeName(candidate.counterpartyName)} — {candidate.paymentPurpose}
      </Typography>
    </Box>
  );
}

export type CashState = {
  walletId: string | null;
  paidOn: string;
  categoryId: string;
  /** Set when the account is in another currency than the bill: what reached it. */
  walletAmount?: number;
};

/** The "wallet" of cash handed over in person and kept nowhere: booked with no wallet. */
export const IN_HAND = 'in-hand';

/** A wallet the cash went into, or cash in hand kept in none. */
export function cashSource(
  walletId: string,
  walletAmount?: number,
): { payFromWalletId?: string; inHand?: boolean; walletAmount?: number } {
  return walletId === IN_HAND ? { inHand: true } : { payFromWalletId: walletId, walletAmount };
}

/** An account in another currency cannot be booked without the amount that reached it. */
export const amountMissing = (walletAmount: number | undefined): boolean =>
  walletAmount !== undefined && !(walletAmount > 0);

/** Where and when a cash payment was made; the server records it as a transaction. */
export function CashFields(props: {
  wallets: WalletOption[];
  categories: Category[];
  value: CashState;
  onChange: (next: CashState) => void;
  /** Booking a payment already recorded: its own day stands, so none is asked for. */
  hideDate?: boolean;
  /** A loan's bill: the money moves into the loan account, with no category. */
  loan?: boolean;
  billCurrency: string;
  amount: AccountAmount;
}): React.JSX.Element {
  const t = useIntlayer('payableMarkPaid');
  const unbookedText = useIntlayer('payablesUnbooked');
  const { value, onChange } = props;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {/* Cash in hand is always an option: a sale paid in person needs no wallet. */}
      <AccountField
        id="mark-paid-wallet"
        label={t.wallet.value}
        wallets={props.wallets}
        billCurrency={props.billCurrency}
        value={value.walletId ?? ''}
        onChange={walletId => onChange({ ...value, walletId })}
        amount={props.amount}
      />
      {!props.hideDate && (
        <Box>
          <Typography component="label" htmlFor="mark-paid-date" variant="caption">
            {t.paidOn.value}
          </Typography>
          <CustomDatePicker
            id="mark-paid-date"
            large
            value={value.paidOn}
            maxDate={today()}
            onChange={paidOn => onChange({ ...value, paidOn })}
          />
        </Box>
      )}
      <Box sx={props.loan ? { display: 'none' } : undefined}>
        <Typography component="label" htmlFor="mark-paid-category" variant="caption">
          {t.category.value}
        </Typography>
        <CategoryPickerField
          id="mark-paid-category"
          ariaLabel={t.category.value}
          value={value.categoryId}
          categories={props.categories}
          placeholder={t.noCategory.value}
          clearLabel={t.noCategory.value}
          onChange={categoryId => onChange({ ...value, categoryId })}
        />
      </Box>
      <Alert severity="info">
        {props.loan
          ? t.loanHint.value
          : value.walletId === IN_HAND
            ? unbookedText.inHandHint.value
            : t.cashHint.value}
      </Alert>
    </Box>
  );
}

export type AmountState = { amount: string; feeAmount: string };

/**
 * How much of the bill this payment settles.
 *
 * Pre-filled with everything still outstanding — the common case is paying the
 * rest — but a smaller number is the whole point: the client who sent 400 of
 * 1000 has paid 400, not nothing.
 */
export function AmountFields(props: {
  currency: string;
  locale: string;
  paidSoFar: number;
  outstanding: number;
  value: AmountState;
  onChange: (next: AmountState) => void;
}): React.JSX.Element {
  const t = useIntlayer('payableMarkPaid');
  const { value, onChange } = props;
  const amount = Number(value.amount);
  const slack = halfUnitOf(props.currency);
  const step = 1 / 10 ** amountScaleOf(props.currency);
  const tooMuch = Number.isFinite(amount) && amount > props.outstanding + slack;
  const partial = Number.isFinite(amount) && amount > 0 && amount < props.outstanding - slack;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {props.paidSoFar > 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t.paidSoFar.value}{' '}
          <PrivateAmount>
            {formatMoney(props.paidSoFar, props.currency, props.locale)}
          </PrivateAmount>{' '}
          · {t.outstanding.value}{' '}
          <PrivateAmount>
            {formatMoney(props.outstanding, props.currency, props.locale)}
          </PrivateAmount>
        </Typography>
      )}
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        <TextField
          size="small"
          type="number"
          label={String(t.amount.value)}
          value={value.amount}
          error={tooMuch}
          helperText={tooMuch ? String(t.amountTooMuch.value) : undefined}
          onChange={event => onChange({ ...value, amount: event.target.value })}
          sx={{ flex: '1 1 140px' }}
          slotProps={{
            htmlInput: { min: 0, step, 'aria-label': String(t.amount.value) },
          }}
        />
        <TextField
          size="small"
          type="number"
          label={String(t.feeAmount.value)}
          value={value.feeAmount}
          onChange={event => onChange({ ...value, feeAmount: event.target.value })}
          sx={{ flex: '1 1 140px' }}
          slotProps={{
            htmlInput: { min: 0, step, 'aria-label': String(t.feeAmount.value) },
          }}
        />
      </Box>
      {Number(value.feeAmount) > 0 && <Alert severity="info">{t.feeHint.value}</Alert>}
      {partial && <Alert severity="info">{t.partialHint.value}</Alert>}
    </Box>
  );
}

/** What has already been paid against the bill, newest first. */
export function PaymentLog(props: {
  payments: PayablePayment[];
  currency: string;
  locale: string;
  removingId: string | null;
  /** A payment is saving: nothing is removed meanwhile. */
  busy?: boolean;
  onRemove: (paymentId: string) => void;
}): React.JSX.Element | null {
  const t = useIntlayer('payableMarkPaid');
  const unbookedText = useIntlayer('payablesUnbooked');
  if (props.payments.length === 0) {
    return null;
  }
  return (
    <Box>
      <Typography
        variant="body2"
        sx={{
          fontWeight: 500,
          mb: 0.5,
        }}
      >
        {t.paymentsTitle.value}
      </Typography>
      {props.payments.map(payment => (
        <Box
          key={payment.id}
          sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'space-between' }}
        >
          <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {payment.paidOn} ·{' '}
            <PrivateAmount>
              {formatMoney(Number(payment.amount), props.currency, props.locale)}
            </PrivateAmount>
            {Number(payment.feeAmount) > 0 && (
              <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>
                {' '}
                ({String(t.feeAmount.value)}{' '}
                <PrivateAmount>
                  {formatMoney(Number(payment.feeAmount), props.currency, props.locale)}
                </PrivateAmount>
                )
              </Typography>
            )}
            {/* Recorded without money: it counts once its bank row or wallet is known. */}
            {!payment.transactionId && (
              <Typography component="span" variant="caption" sx={{ color: 'var(--attention)' }}>
                {' · '}
                {unbookedText.notInAccount.value}
              </Typography>
            )}
          </Typography>
          <IconButton
            size="small"
            aria-label={String(t.removePayment.value)}
            disabled={props.busy || props.removingId === payment.id}
            onClick={() => props.onRemove(payment.id)}
          >
            <Trash2 size={16} />
          </IconButton>
        </Box>
      ))}
    </Box>
  );
}
