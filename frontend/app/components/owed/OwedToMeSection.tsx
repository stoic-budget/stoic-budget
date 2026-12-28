'use client';

import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { AmountTextField, readFormAmount } from '@/app/components/ui/amount-text-field';
import { Button } from '@/app/components/ui/button';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { moneyText } from '@/app/lib/typed-money';
import { ActionRow } from '../transactions/TransactionActionRow';
import type { Transaction } from '../transactions/types';
import { useRowOwed } from './useOwedToMe';

interface OwedToMeSectionProps {
  transaction: Transaction;
  /** False where the drawer is read-only (a pending row, a viewer). */
  enabled: boolean;
}

/** "Someone owes me for this" on an expense: who, how much, and where it stands. */
export function OwedToMeSection({
  transaction,
  enabled,
}: OwedToMeSectionProps): React.JSX.Element | null {
  const t = useIntlayer('owedToMe');
  const transactionId = transaction.id;
  // What the expense cost: the most that can be owed for it.
  const cost = transaction.debit;
  const currency = transaction.currency ?? '';
  const { locale } = useLocale();
  // A paired row is a transfer or a refunded expense: nobody owes for it.
  const eligible =
    enabled && transaction.transactionType === 'expense' && !transaction.transferPairId;
  const { owed, save, remove, writeOff } = useRowOwed(transactionId, t.failed.value, eligible);
  const [editing, setEditing] = useState(false);
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');

  const money = (value: number) => formatMoney(value, currency, locale);
  const startEditing = () => {
    setPerson('');
    setAmount(moneyText(cost, currency));
    setEditing(true);
  };
  const submit = () => {
    save.mutate(
      { person: person.trim(), amount: readFormAmount(amount, currency) ?? 0 },
      { onSuccess: () => setEditing(false) },
    );
  };
  const valid = person.trim().length > 0 && (readFormAmount(amount, currency) ?? 0) >= 0.01;

  if (!eligible) return null;

  if (editing) {
    return (
      <div className="seneca-owed-form">
        <TextField
          size="small"
          label={t.who.value}
          value={person}
          onChange={event => setPerson(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 120 } }}
        />
        <AmountTextField
          size="small"
          label={t.howMuch.value}
          value={amount}
          onChange={setAmount}
          currency={currency}
        />
        <div className="seneca-owed-form__buttons">
          <Button onClick={submit} disabled={!valid || save.isPending}>
            {t.save.value}
          </Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>
            {t.cancel.value}
          </Button>
        </div>
      </div>
    );
  }

  if (!owed) {
    return <ActionRow label={t.action.value} hint={t.actionHint.value} onClick={startEditing} />;
  }

  const status = owed.writtenOff
    ? t.writtenOff.value
    : owed.open === 0
      ? t.settled.value
      : t.owes.value;
  return (
    <div className="seneca-owed-row">
      <p className="seneca-owed-row__status">
        {status
          .replace('{{person}}', owed.person)
          .replace('{{open}}', money(owed.open))
          .replace('{{amount}}', money(owed.amount))}
      </p>
      <div className="seneca-owed-form__buttons">
        {owed.canWriteOff && (
          <Button variant="ghost" onClick={() => writeOff.mutate()} disabled={writeOff.isPending}>
            {t.writeOff.value}
          </Button>
        )}
        <Button variant="ghost" onClick={() => remove.mutate()} disabled={remove.isPending}>
          {t.remove.value}
        </Button>
      </div>
    </div>
  );
}
