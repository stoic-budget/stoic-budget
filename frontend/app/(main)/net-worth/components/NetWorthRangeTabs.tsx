'use client';

import type React from 'react';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer } from '@/app/i18n';
import { NET_WORTH_RANGES, type NetWorthRange } from '../hooks/useNetWorth';

/** Months as months: 30 days reads "1M", the way a stock chart names its windows. */
const SHORT: Partial<Record<NetWorthRange, string>> = { '30d': '1M', '90d': '3M', '180d': '6M' };

export function useRangeLabel(): (range: NetWorthRange) => string {
  const t = useIntlayer('netWorthPage');
  return range => (range === 'all' ? t.rangeAll.value : (SHORT[range] ?? range.toUpperCase()));
}

/** The window, under the chart it changes. A custom window leaves no tab picked. */
export function NetWorthRangeTabs({
  range,
  isCustom,
  onChange,
}: {
  range: NetWorthRange;
  isCustom: boolean;
  onChange: (range: NetWorthRange) => void;
}): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  const label = useRangeLabel();
  // A window only a link opens (1d, 3y, 5y) gets a tab of its own while it is on.
  const offered = NET_WORTH_RANGES.includes(range)
    ? NET_WORTH_RANGES
    : [...NET_WORTH_RANGES, range];
  return (
    <TextTabs<string>
      value={isCustom ? '' : range}
      onChange={next => onChange(next as NetWorthRange)}
      options={offered.map(option => ({ value: option, label: label(option) }))}
      ariaLabel={t.title.value}
    />
  );
}
