'use client';

import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { startsCountingOf } from '@/app/components/payees/usePayeeFlowRule';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import type { CryptoTransaction } from '../hooks/useCrypto';
import { useNameCryptoAddress } from '../hooks/useCryptoRowActions';

export type NameAddressLabels = {
  name: string;
  rename: string;
  field: string;
  hint: string;
  failed: string;
  /** "This address will start counting … Past transfers that change: {count}. Count them?" */
  startsCounting: string;
  /** The same with no past transfer to change: only later ones will count. */
  startsCountingNone: string;
  joinAndCount: string;
  save: string;
  cancel: string;
};

const LABEL_ON_TOP = { inputLabel: { shrink: true } } as const;

/**
 * Gives the counterparty address of one transfer a name, or a new one. A name
 * that is a payee whose rule counts its transfers asks first, with how many
 * past transfers would start counting: the address joins and counts, or Cancel
 * leaves it unnamed. It cannot join and stay out of the rule.
 */
export function NameAddressDialog({
  transaction,
  onClose,
  labels,
}: {
  transaction: CryptoTransaction;
  onClose: () => void;
  labels: NameAddressLabels;
}): React.JSX.Element {
  const [name, setName] = useState(transaction.addressName ?? '');
  /** How many past transfers would start counting (perhaps 0), once the backend asked. */
  const [asking, setAsking] = useState<number | null>(null);
  const naming = useNameCryptoAddress();
  const trimmed = name.trim();

  const submit = async (countTransfers?: true) => {
    if (!trimmed) return;
    try {
      await naming.mutateAsync({ transactionId: transaction.id, name: trimmed, countTransfers });
      onClose();
    } catch (error) {
      const count = startsCountingOf(error);
      if (count === null) {
        toast.error(labels.failed);
      } else {
        setAsking(count);
      }
    }
  };

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      title={transaction.addressName ? labels.rename : labels.name}
      size="sm"
      footer={
        <ModalFooter
          onCancel={onClose}
          cancelText={labels.cancel}
          onConfirm={() => void submit(asking === null ? undefined : true)}
          confirmText={asking === null ? labels.save : labels.joinAndCount}
          isConfirmLoading={naming.isPending}
          isConfirmDisabled={!trimmed || naming.isPending}
        />
      }
    >
      <Typography
        variant="body2"
        sx={{ fontFamily: 'monospace', wordBreak: 'break-all', color: 'var(--text-muted)', mb: 2 }}
      >
        {transaction.counterparty}
      </Typography>
      <TextField
        autoFocus
        fullWidth
        size="small"
        label={labels.field}
        value={name}
        onChange={event => {
          setName(event.target.value);
          setAsking(null);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && asking === null) void submit();
        }}
        slotProps={{ ...LABEL_ON_TOP, htmlInput: { maxLength: 200 } }}
      />
      <Typography variant="body2" sx={{ fontSize: 13, color: 'var(--text-muted)', mt: 1.5 }}>
        {labels.hint}
      </Typography>
      {asking !== null && (
        <Typography role="status" variant="body2" sx={{ fontSize: 14, mt: 2 }}>
          {asking === 0
            ? labels.startsCountingNone
            : labels.startsCounting.replace('{count}', String(asking))}
        </Typography>
      )}
    </ModalShell>
  );
}
