import { joinSummary } from '@/app/components/ui/page-title';

type Labels = Record<
  | 'tabAll'
  | 'tabDetected'
  | 'tabActive'
  | 'tabPaused'
  | 'tabCancelled'
  | 'riskPriceChanged'
  | 'riskDateShifted'
  | 'riskMissingCharge'
  | 'searchLabel'
  | 'upcomingCharges',
  { value: string }
>;

/** What the Subscriptions page shows right now, after its title: each filter in force. */
export function subscriptionsTitleSummary(
  t: Labels,
  filters: {
    status: string;
    search: string;
    owner: string | null | false;
    category: string | null | undefined;
    riskStatus: string | null | undefined;
    matrix: boolean;
  },
): string | undefined {
  const statusLabels: Record<string, string> = {
    all: t.tabAll.value,
    detected: t.tabDetected.value,
    active: t.tabActive.value,
    paused: t.tabPaused.value,
    cancelled: t.tabCancelled.value,
  };
  const riskLabels: Record<string, string> = {
    price_changed: t.riskPriceChanged.value,
    date_shifted: t.riskDateShifted.value,
    missing_charge: t.riskMissingCharge.value,
  };
  const search = filters.search.trim();
  return joinSummary([
    statusLabels[filters.status],
    search && `${t.searchLabel.value}: “${search}”`,
    filters.owner,
    filters.category,
    filters.riskStatus && riskLabels[filters.riskStatus],
    filters.matrix && t.upcomingCharges.value,
  ]);
}
