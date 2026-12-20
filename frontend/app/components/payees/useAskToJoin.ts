'use client';

import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { offerAction } from './offer-action-toast';
import { startsCountingOf } from './usePayeeFlowRule';
import { useMergePayees } from './usePayees';

/**
 * For a change refused because an address would join a payee whose rule counts
 * its transfers: asks "Join and count" or Cancel, and calls `joinAndCount` on
 * the first. Answers false, asking nothing, for any other failure.
 */
export function useAskToJoin() {
  const t = useIntlayer('payeeFlowRule');
  return (error: unknown, joinAndCount: () => void): boolean => {
    const count = startsCountingOf(error);
    if (count === null) {
      return false;
    }
    offerAction({
      message:
        count === 0
          ? t.joinStartsCountingNone.value
          : t.joinStartsCounting.value.replace('{count}', String(count)),
      applyLabel: t.joinAndCount.value,
      dismissLabel: t.cancel.value,
      onApply: joinAndCount,
    });
    return true;
  };
}

/**
 * Merges payees. Payees bringing an address into a payee whose rule counts its
 * transfers ask first, as naming the address does; Cancel leaves both payees
 * as they were.
 */
export function useAskingMerge(failed: string) {
  const mergePayees = useMergePayees();
  const askToJoin = useAskToJoin();
  const merge = (
    payees: { targetId: string; sourceIds: string[] },
    onMerged: () => void,
    countTransfers?: true,
  ): void => {
    void mergePayees.mutateAsync({ ...payees, countTransfers }).then(onMerged, (error: unknown) => {
      if (!askToJoin(error, () => merge(payees, onMerged, true))) {
        toast.error(getApiErrorMessage(error, failed));
      }
    });
  };
  return { merge, isPending: mergePayees.isPending };
}
