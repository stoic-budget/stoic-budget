'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { AmountTextField, readFormAmount } from '@/app/components/ui/amount-text-field';
import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { roundToScale } from '@/app/lib/contracts/money/minor';
import { formatMoney } from '@/app/lib/format-money';
import { localizeStatementCategoryName } from '@/app/lib/statement-categories';
import { moneyText } from '@/app/lib/typed-money';
import { useBudgetCover } from '../hooks/useBudgetCover';
import type { BudgetItem } from '../hooks/useBudgetsPage';

interface BudgetCoverProps {
  budget: BudgetItem;
  /** Every budget on the page: the ones with room are offered, and moves name their other side. */
  peers: BudgetItem[];
  /** Whether the page shows the periods we are in; a move is made for the period now only. */
  current: boolean;
}

/** The first day after the budget's period: a move is kept under the period's own last day, not the window's. */
function nextPeriod(budget: BudgetItem): string {
  const start = new Date(`${budget.periodStart}T00:00:00Z`);
  if (budget.periodType === 'weekly') start.setUTCDate(start.getUTCDate() + 7);
  else if (budget.periodType === 'annual') start.setUTCFullYear(start.getUTCFullYear() + 1);
  else start.setUTCMonth(start.getUTCMonth() + (budget.periodType === 'quarterly' ? 3 : 1));
  return start.toISOString().slice(0, 10); // not money: a calendar day
}

const roomOf = (budget: BudgetItem): number =>
  (budget.availableAmount ?? 0) - (budget.spentAmount ?? 0);

/**
 * "Cover from another budget" on an overspent card, and the moves already made
 * in this period, each with its way back. Limits are never edited: the move
 * lives for one period and next period starts from the normal limits.
 */
export function BudgetCover({ budget, peers, current }: BudgetCoverProps) {
  const t = useIntlayer('budgetCover');
  const { locale } = useLocale();
  const { cover, undo, busy } = useBudgetCover();
  const [open, setOpen] = useState(false);
  const [fromId, setFromId] = useState('');
  const [amount, setAmount] = useState('');
  const moved = readFormAmount(amount, budget.currency);
  const money = (value: number) =>
    formatMoney(value, budget.currency, locale, { fractionDigits: 0 });
  const nameOf = (id: string) => {
    const peer = peers.find(item => item.id === id);
    return peer ? localizeStatementCategoryName(peer.name, locale) : '';
  };

  const moves = (budget.periodMoves ?? []).filter(
    move => budget.periodStart && move.end >= budget.periodStart && move.end < nextPeriod(budget),
  );
  const over = -roomOf(budget);
  const known = budget.spentAmount !== null && budget.availableAmount != null;
  const donors = peers.filter(
    peer =>
      peer.id !== budget.id &&
      peer.periodType === budget.periodType &&
      peer.currency === budget.currency &&
      peer.isActive !== false &&
      peer.spentAmount !== null &&
      peer.availableAmount != null &&
      roomOf(peer) > 0,
  );
  const canOffer = current && budget.isActive !== false && known && over > 0 && donors.length > 0;

  const choose = (id: string) => {
    const donor = donors.find(peer => peer.id === id);
    setFromId(id);
    if (donor) {
      setAmount(
        moneyText(roundToScale(Math.min(over, roomOf(donor)), budget.currency), budget.currency),
      );
    }
  };
  const submit = () =>
    cover.mutate(
      { id: budget.id, fromBudgetId: fromId, amount: moved ?? 0 },
      { onSuccess: () => setOpen(false) },
    );

  return (
    <>
      {moves.map(move => {
        const received = move.amount > 0;
        const template = (received ? t.movedFrom : t.movedTo).value.replace(
          '{{name}}',
          nameOf(move.peerId),
        );
        return (
          <Typography
            key={move.id}
            variant="caption"
            sx={{ display: 'block', mt: 0.5, color: 'text.secondary' }}
          >
            {fillTemplateNodes(template, { amount: money(Math.abs(move.amount)) })}{' '}
            <Button
              size="small"
              disabled={busy}
              onClick={() => undo.mutate({ id: budget.id, moveId: move.id })}
              sx={{ minWidth: 0, p: 0, textTransform: 'none', verticalAlign: 'baseline' }}
            >
              {t.undo}
            </Button>
          </Typography>
        );
      })}
      {canOffer && !open && (
        <Button
          size="small"
          onClick={() => {
            setOpen(true);
            choose(donors[0].id);
          }}
          sx={{ mt: 1, px: 0, textTransform: 'none' }}
        >
          {t.action}
        </Button>
      )}
      {canOffer && open && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', mt: 1.5 }}>
          <TextField
            select
            size="small"
            label={t.fromLabel.value}
            value={fromId}
            onChange={event => choose(event.target.value)}
            slotProps={{ select: { native: true } }}
            sx={{ minWidth: 200 }}
          >
            {donors.map(peer => (
              <option key={peer.id} value={peer.id}>
                {localizeStatementCategoryName(peer.name, locale)} —{' '}
                {t.roomLeft.value.replace('{{amount}}', money(roomOf(peer)))}
              </option>
            ))}
          </TextField>
          <AmountTextField
            size="small"
            label={t.amountLabel.value}
            value={amount}
            onChange={setAmount}
            currency={budget.currency}
            sx={{ width: 120 }}
          />
          <Button
            variant="contained"
            size="small"
            disabled={busy || !fromId || !((moved ?? 0) > 0)}
            onClick={submit}
          >
            {t.confirm}
          </Button>
          <Button size="small" onClick={() => setOpen(false)}>
            {t.cancel}
          </Button>
        </Box>
      )}
    </>
  );
}
