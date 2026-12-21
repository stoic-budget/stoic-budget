'use client';

import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { Button } from '@/app/components/ui/button';
import { useIntlayer } from '@/app/i18n';
import { useOwnAccountMove } from './hooks/useOwnAccountMove';
import { ActionRow } from './TransactionActionRow';
import type { Transaction } from './types';

/**
 * "Moved to my own account (not tracked here)" on an expense: money that went
 * to a savings pot at another bank is neither spending nor income. The totals
 * name it instead of dropping it.
 */
export function OwnAccountMoveSection({
  transaction,
}: {
  transaction: Transaction;
}): React.JSX.Element | null {
  const t = useIntlayer('ownAccountMove');
  const { saving, move, undo } = useOwnAccountMove(transaction.id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const moved = transaction.movedToOwnAccount === true && transaction.excludedFromBudgets === true;
  // Income, a transfer leg or a crypto row has no such move.
  const eligible =
    transaction.transactionType === 'expense' &&
    !transaction.transferPairId &&
    !transaction.cryptoWalletId;
  if (!(eligible || moved)) return null;

  if (moved) {
    const status = transaction.ownAccountName
      ? t.movedTo.value.replace('{{name}}', transaction.ownAccountName)
      : t.moved.value;
    return (
      <div className="seneca-own-move">
        <p className="seneca-own-move__status">{status}</p>
        <div className="seneca-own-move__buttons">
          <Button variant="ghost" onClick={undo} disabled={saving}>
            {t.undo.value}
          </Button>
        </div>
      </div>
    );
  }
  if (editing) {
    return (
      <div className="seneca-own-move">
        <TextField
          size="small"
          label={t.nameLabel.value}
          placeholder={t.namePlaceholder.value}
          value={name}
          onChange={event => setName(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 120 } }}
        />
        <div className="seneca-own-move__buttons">
          <Button onClick={() => move(name, () => setEditing(false))} disabled={saving}>
            {t.save.value}
          </Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>
            {t.cancel.value}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <ActionRow
      label={t.action.value}
      hint={t.actionHint.value}
      onClick={() => {
        setName('');
        setEditing(true);
      }}
    />
  );
}
