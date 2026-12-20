import { useIntlayer } from '@/app/i18n';
import type { ActivityCardLabels } from '../components/ActivityCard';

/** The labels of the activity block: its tabs, the transactions and the realised gains. */
export function useActivityLabels(): ActivityCardLabels {
  const t = useIntlayer('cryptoPage');
  return {
    tabs: t.activityTabs.value,
    transactions: {
      title: t.transactionsTab.value,
      empty: t.noTransactions.value,
      date: t.date.value,
      wallet: t.wallet.value,
      counterparty: t.counterparty.value,
      amount: t.amount.value,
      worth: t.worth.value,
      noPrice: t.noPrice.value,
      received: t.received.value,
      sent: t.sent.value,
      receivedFrom: t.receivedFrom.value,
      sentTo: t.sentTo.value,
      openInExplorer: t.openInExplorer.value,
      nameAddress: t.nameAddress.value,
      renameAddress: t.renameAddress.value,
    },
    naming: {
      name: t.nameAddress.value,
      rename: t.renameAddress.value,
      field: t.addressNameLabel.value,
      hint: t.addressNameHint.value,
      failed: t.addressNameFailed.value,
      startsCounting: t.addressStartsCounting.value,
      startsCountingNone: t.addressStartsCountingNone.value,
      joinAndCount: t.joinAndCount.value,
      save: t.save.value,
      cancel: t.cancel.value,
    },
    gains: {
      title: t.gains.value,
      hint: t.gainsHint.value,
      empty: t.gainsEmpty.value,
      allYears: t.allYears.value,
      asset: t.asset.value,
      sold: t.soldOn.value,
      acquired: t.acquiredOn.value,
      amount: t.amount.value,
      proceeds: t.proceeds.value,
      noPrice: t.noPrice.value,
      cost: t.costBasis.value,
      gain: t.realized.value,
      heldDays: t.heldDays.value,
      exportCsv: t.exportCsv.value,
      basisIncomplete: t.basisIncomplete.value,
      basisIncompleteHint: t.basisIncompleteHint.value,
      acquiredUnknown: t.acquiredUnknown.value,
      totalRealized: t.totalRealized.value,
      lotCount: t.lotCount.value,
      showUncovered: t.showUncovered.value,
      hideUncovered: t.hideUncovered.value,
    },
  };
}
