import { useIntlayer } from '@/app/i18n';
import { getNestedValue, resolveLabel } from '@/app/lib/side-panel-utils';
import type { StatementExtrasContext } from './filter-summary';

/** The names of the filters as the documents heading says them. */
export function useSummaryLabels(
  filterLabels: Record<'type' | 'status' | 'from', string>,
  optionLabels: Record<
    | 'drawerTo'
    | 'drawerKeywords'
    | 'drawerAmount'
    | 'drawerLimit'
    | 'drawerGroupBy'
    | 'drawerHas'
    | 'hasCurrency'
    | 'drawerApproved'
    | 'drawerBillable'
    | 'columnExported'
    | 'paid'
    | 'yes'
    | 'no',
    string
  >,
): StatementExtrasContext['labels'] {
  const titleText = useIntlayer('transactionsPageTitle');
  const subscriptionText = useIntlayer('statementSubscriptionFilter');
  return {
    search: resolveLabel(getNestedValue(titleText, ['search'])),
    type: filterLabels.type,
    status: filterLabels.status,
    from: filterLabels.from,
    to: optionLabels.drawerTo,
    keywords: optionLabels.drawerKeywords,
    amount: optionLabels.drawerAmount,
    limit: optionLabels.drawerLimit,
    groupBy: optionLabels.drawerGroupBy,
    has: optionLabels.drawerHas,
    currency: optionLabels.hasCurrency,
    approved: optionLabels.drawerApproved,
    billable: optionLabels.drawerBillable,
    exported: optionLabels.columnExported,
    paid: optionLabels.paid,
    subscription: subscriptionText.label.value,
    yes: optionLabels.yes,
    no: optionLabels.no,
  };
}
