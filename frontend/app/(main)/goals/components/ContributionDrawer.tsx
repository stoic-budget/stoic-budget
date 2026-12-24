'use client';

import TextField from '@mui/material/TextField';
import { AmountTextField, readFormAmount } from '@/app/components/ui/amount-text-field';
import { GoalSideDrawer } from './GoalSideDrawer';

interface ContributionDrawerProps {
  open: boolean;
  title: string;
  amount: string;
  /** The goal's currency, for how many decimals the amount may have. */
  currency?: string;
  note: string;
  saving: boolean;
  labels: { amount: string; note: string; save: string; cancel: string };
  onAmountChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function ContributionDrawer({
  open,
  title,
  amount,
  currency,
  note,
  saving,
  labels,
  onAmountChange,
  onNoteChange,
  onClose,
  onSave,
}: ContributionDrawerProps) {
  // Zero would be a no-op row in the log; anything else, including a
  // negative withdrawal, is a real movement.
  const canSave = (readFormAmount(amount, currency, true) ?? 0) !== 0;

  return (
    <GoalSideDrawer
      open={open}
      title={title}
      saving={saving}
      canSave={canSave}
      labels={labels}
      onClose={onClose}
      onSave={onSave}
    >
      <AmountTextField
        label={labels.amount}
        autoFocus
        fullWidth
        value={amount}
        onChange={onAmountChange}
        currency={currency}
        signed
      />
      <TextField
        label={labels.note}
        fullWidth
        value={note}
        onChange={event => onNoteChange(event.target.value)}
      />
    </GoalSideDrawer>
  );
}
