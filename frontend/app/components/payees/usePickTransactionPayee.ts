'use client';

import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { TransactionPayeeResult } from '@/app/lib/contracts';
import { offerAction } from './offer-action-toast';
import type { PayeeChoice } from './types';
import { startsCountingOf } from './usePayeeFlowRule';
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
  const t = useIntlayer('payeeFlowRule');
  const setPayee = useSetTransactionPayee();
  const pick = (choice: PayeeChoice, name: string, countTransfers?: true): void => {
    void setPayee.mutateAsync({ transactionId, choice: { ...choice, countTransfers } }).then(
      result => onPicked(result, name),
      (error: unknown) => {
        const count = startsCountingOf(error);
        if (count === null) {
          toast.error(getApiErrorMessage(error, failed));
          return;
        }
        offerAction({
          message:
            count === 0
              ? t.joinStartsCountingNone.value
              : t.joinStartsCounting.value.replace('{count}', String(count)),
          applyLabel: t.joinAndCount.value,
          dismissLabel: t.cancel.value,
          onApply: () => pick(choice, name, true),
        });
      },
    );
  };
  return { pick, isPending: setPayee.isPending };
}
