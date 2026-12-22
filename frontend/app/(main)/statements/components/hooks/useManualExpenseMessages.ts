'use client';

import { useIntlayer } from '@/app/i18n';

/** What the toasts of a hand-entered expense say. */
export function useManualExpenseMessages() {
  const list = useIntlayer('statementsListUi');
  const offline = useIntlayer('offlineBanner');
  return {
    created: list.manualExpenseCreated.value,
    failed: list.manualExpenseFailed.value,
    goalNotLinked: list.manualExpenseGoalNotLinked.value,
    savedOffline: offline.savedOffline.value,
  };
}
