'use client';

import toast from 'react-hot-toast';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { TransactionPayeeResult } from '@/app/lib/contracts';
import type { PayeeChoice } from './types';
import { useAskToJoin } from './useAskToJoin';
import { useSetTransactionPayee } from './usePayees';

/**
 * Moves a row to the payee picked in its drawer. A crypto row's address moves
 * with it, so a payee whose rule counts its transfers asks first, as naming the
 * address does: "Join and count", or dismissing leaves the row where it was.
 */
export function usePickTransactionPayee(
  transactionId: string,
  failed: string,
  onPicked: (result: TransactionPayeeResult, name: string) => void,
) {
  const askToJoin = useAskToJoin();
  const setPayee = useSetTransactionPayee();
  const pick = (choice: PayeeChoice, name: string, countTransfers?: true): void => {
    void setPayee.mutateAsync({ transactionId, choice: { ...choice, countTransfers } }).then(
      result => onPicked(result, name),
      (error: unknown) => {
        if (!askToJoin(error, () => pick(choice, name, true))) {
          toast.error(getApiErrorMessage(error, failed));
        }
      },
    );
  };
  return { pick, isPending: setPayee.isPending };
}
