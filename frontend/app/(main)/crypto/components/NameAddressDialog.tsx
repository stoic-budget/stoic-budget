'use client';

import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import type { CryptoTransaction } from '../hooks/useCrypto';
import { useNameCryptoAddress } from '../hooks/useCryptoRowActions';

export type NameAddressLabels = {
  name: string;
  rename: string;
  field: string;
  hint: string;
  failed: string;
  save: string;
  cancel: string;
};

const LABEL_ON_TOP = { inputLabel: { shrink: true } } as const;

/** Gives the counterparty address of one transfer a name, or a new one. */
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
  const naming = useNameCryptoAddress();
  const trimmed = name.trim();

  const submit = async () => {
    if (!trimmed) return;
    try {
      await naming.mutateAsync({ transactionId: transaction.id, name: trimmed });
      onClose();
    } catch {
      toast.error(labels.failed);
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
          onConfirm={() => void submit()}
          confirmText={labels.save}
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
        onChange={event => setName(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') void submit();
        }}
        slotProps={{ ...LABEL_ON_TOP, htmlInput: { maxLength: 200 } }}
      />
      <Typography variant="body2" sx={{ fontSize: 13, color: 'var(--text-muted)', mt: 1.5 }}>
        {labels.hint}
      </Typography>
    </ModalShell>
  );
}
