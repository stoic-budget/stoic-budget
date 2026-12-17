'use client';

import type React from 'react';
import DetailsDrawer from '@/app/components/transactions/DetailsDrawer';
import { useCryptoTransactionDetails } from '../hooks/useCryptoRowActions';

type CryptoTransactionDrawerProps = {
  /** The row to show; it stays set while the drawer slides away. */
  transactionId: string | null;
  open: boolean;
  onClose: () => void;
};

/** The transaction drawer every list opens, for a transfer on the Crypto page. */
export function CryptoTransactionDrawer({
  transactionId,
  open,
  onClose,
}: CryptoTransactionDrawerProps): React.JSX.Element {
  const details = useCryptoTransactionDetails(transactionId);
  const changed = () => {
    void details.refresh();
    onClose();
  };
  return (
    <DetailsDrawer
      open={open && details.transaction !== null}
      transaction={details.transaction}
      categories={details.categories}
      onClose={onClose}
      onUpdateCategory={details.setCategory}
      onSplitDone={changed}
      onChanged={changed}
    />
  );
}
