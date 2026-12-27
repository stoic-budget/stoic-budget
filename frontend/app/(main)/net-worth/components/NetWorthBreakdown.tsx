'use client';

import Box from '@mui/material/Box';
import type React from 'react';
import { useEffect, useState } from 'react';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import type { ClassificationPatch, NetWorthData } from '../hooks/useNetWorth';
import { AllocationCard } from './AllocationCard';
import { AttributionCard } from './AttributionCard';
import { ASSET_CLASS_KEYS } from './InvestmentsCard';
import { cardSx } from './net-worth-ui';
import { RiskCard } from './RiskCard';

type Cut = 'change' | 'sheet' | 'class' | 'risk';

/** Tabs on one line that scrolls sideways on a phone, rather than wrapping under each other. */
export const ONE_ROW = {
  overflowX: 'auto',
  '& .seneca-text-tabs': { flexWrap: 'nowrap', whiteSpace: 'nowrap' },
} as const;

/**
 * The total taken apart, one way at a time: which lines moved it, how it
 * splits on the balance sheet and by asset class, and how much of it is at
 * risk. One card and a switch, where there were four cards in a column.
 */
export function NetWorthBreakdown({
  data,
  locale,
  classify,
  focus,
}: {
  data: NetWorthData;
  locale: string;
  classify: (accountId: string, patch: ClassificationPatch) => void;
  /** The deep-link target the page arrived with (`?focus=`). */
  focus: string | null;
}): React.JSX.Element | null {
  const t = useIntlayer('netWorthPage');
  // A link to the risk card (an insight about a risky allocation) opens on it.
  const [picked, setPicked] = useState<Cut>(focus === 'card:risk' ? 'risk' : 'change');
  // The same link followed while the page is already open.
  useEffect(() => {
    if (focus === 'card:risk') {
      setPicked('risk');
    }
  }, [focus]);
  const currency = data.currency;

  const classes = data.byAssetClass.map(item => {
    const key = (item.key ?? 'other') as keyof typeof ASSET_CLASS_KEYS;
    return {
      code: key,
      name: t[ASSET_CLASS_KEYS[key] as 'classOther'].value,
      amount: item.amount,
      percent: item.percent,
    };
  });
  const cuts: Array<{ value: Cut; label: string }> = [
    ...(data.attribution.byAccount.length > 0
      ? [{ value: 'change' as const, label: t.changeTitle.value }]
      : []),
    ...(data.breakdown.length > 0
      ? [{ value: 'sheet' as const, label: t.balanceSheet.value }]
      : []),
    ...(classes.length > 0 ? [{ value: 'class' as const, label: t.assetClasses.value }] : []),
    ...(data.assetLines.some(line => line.amount !== 0)
      ? [{ value: 'risk' as const, label: t.riskTitle.value }]
      : []),
  ];
  const cut = cuts.find(entry => entry.value === picked)?.value ?? cuts[0]?.value;
  if (!cut) {
    return null;
  }

  return (
    <Box sx={cardSx}>
      <Box sx={{ ...ONE_ROW, mb: 2.5 }}>
        <TextTabs<Cut>
          value={cut}
          onChange={setPicked}
          options={cuts}
          ariaLabel={t.allocation.value}
        />
      </Box>

      {cut === 'change' && (
        <AttributionCard
          embedded
          attribution={data.attribution}
          savings={data.savings}
          formatMoney={value => formatMoney(value, currency, locale, { fractionDigits: 0 })}
          labels={{
            title: t.changeTitle.value,
            hint: t.changeHint.value,
            savings: t.savingsRate.value,
            kinds: {
              money: t.changeMoney.value,
              adjustment: t.changeAdjustment.value,
              revaluation: t.changeRevaluation.value,
              fx: t.changeFx.value,
            },
          }}
        />
      )}

      {(cut === 'sheet' || cut === 'class') && (
        <AllocationCard
          key={cut}
          embedded
          title={t.allocation.value}
          views={[
            cut === 'sheet'
              ? { key: 'sheet', label: t.balanceSheet.value, items: data.breakdown }
              : { key: 'class', label: t.assetClasses.value, items: classes },
          ]}
          currency={currency}
          locale={locale}
        />
      )}

      {cut === 'risk' && (
        <RiskCard
          riskyPercent={data.riskyPercent}
          lines={data.assetLines}
          currency={currency}
          locale={locale}
          labels={{
            riskyShare: t.riskyShare.value,
            riskyHint: t.riskyHint.value,
            unclassified: t.unclassified.value,
            riskColumn: t.riskColumn.value,
            roleColumn: t.roleColumn.value,
            risk: { low: t.riskLow.value, medium: t.riskMedium.value, high: t.riskHigh.value },
            role: {
              income: t.roleIncome.value,
              neutral: t.roleNeutral.value,
              drain: t.roleDrain.value,
            },
          }}
          onClassify={classify}
        />
      )}
    </Box>
  );
}
