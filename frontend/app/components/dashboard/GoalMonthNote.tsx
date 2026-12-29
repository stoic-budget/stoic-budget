'use client';

import Box from '@mui/material/Box';
import { formatGoalMoney } from '@/app/(main)/goals/components/goal-money';
import { PrivateAmount } from '@/app/components/ui/private-amount';

interface GoalMonthNoteProps {
  /** What the goal moved in the month; null while it cannot be told. */
  amount: number | null;
  currency: string;
  locale: string;
  labels: { saved: string; takenOut: string };
}

/**
 * The line under a goal on a month's card. Money that went in is good news and
 * keeps the card's sage. Money taken out (a refund, a followed account that was
 * spent from) reads as what it is, in plain grey with no minus. Nothing moved
 * shows a bare zero, with no sign and no colour.
 */
export function GoalMonthNote({ amount, currency, locale, labels }: GoalMonthNoteProps) {
  if (amount === null) {
    return (
      <>
        <PrivateAmount>—</PrivateAmount> {labels.saved}
      </>
    );
  }
  const money = formatGoalMoney(Math.abs(amount), currency, locale);
  // The sign follows the figure as printed: ¥0.30 shows as ¥0, and that is a zero.
  const printsZero = money === formatGoalMoney(0, currency, locale);
  if (amount > 0 && !printsZero) {
    return (
      <>
        <PrivateAmount>{`+${money}`}</PrivateAmount> {labels.saved}
      </>
    );
  }
  return (
    <Box component="span" sx={{ color: 'text.secondary' }}>
      <PrivateAmount>{money}</PrivateAmount>{' '}
      {amount < 0 && !printsZero ? labels.takenOut : labels.saved}
    </Box>
  );
}
