'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import type { NetWorthChangeKind, NetWorthData } from '../hooks/useNetWorth';
import { WholeMoney } from './net-worth-ui';
import { RateGapNote } from './RateGapNote';

/** A label over a figure, no frame: the row sits at the foot of the headline card. */
function Figure({
  label,
  value,
  note,
  tone,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  note?: React.ReactNode;
  tone?: 'up' | 'down';
}): React.JSX.Element {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{label}</Typography>
      <Typography
        sx={{
          fontSize: 20,
          fontWeight: 500,
          lineHeight: 1.3,
          fontVariantNumeric: 'tabular-nums',
          color:
            tone === 'up'
              ? 'var(--money-up)'
              : tone === 'down'
                ? 'var(--money-down)'
                : 'text.primary',
        }}
      >
        {value}
      </Typography>
      {note && <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{note}</Typography>}
    </Box>
  );
}

/**
 * The two sides of the total, then what moved it over the window: money the
 * user moved, prices, exchange rates. The three make up the change in the
 * headline; in whole units their sum can differ from it by rounding.
 */
export function NetWorthFigures({
  data,
  locale,
}: {
  data: NetWorthData;
  locale: string;
}): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  const currency = data.currency;
  const money = (value: number) => formatMoney(value, currency, locale, { fractionDigits: 0 });
  const signed = (value: number | null) => {
    if (value === null) return '—';
    const whole = Math.round(value);
    return `${whole > 0 ? '+' : whole < 0 ? '−' : ''}${money(Math.abs(whole))}`;
  };
  const kinds: Record<NetWorthChangeKind, string> = {
    money: t.changeMoney.value,
    adjustment: t.changeAdjustment.value,
    revaluation: t.changeRevaluation.value,
    fx: t.changeFx.value,
  };
  // A share kept reads only when something was kept; spending more than came in
  // already shows as the red figure above it.
  const savings =
    data.savings &&
    data.savings.income !== null &&
    data.savings.rate !== null &&
    data.savings.rate > 0
      ? fillTemplateNodes(t.savingsRate.value.replace('{{rate}}', String(data.savings.rate)), {
          income: money(data.savings.income),
        })
      : undefined;

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: 'repeat(2, minmax(0, 1fr))',
          // One row on a wide screen, however many kinds of change the window had.
          md: `repeat(${2 + data.attribution.byKind.length}, minmax(0, 1fr))`,
        },
        columnGap: 3,
        rowGap: 2.5,
      }}
    >
      <Figure
        label={t.assets}
        value={<WholeMoney value={data.assetsTotal} currency={currency} locale={locale} />}
      />
      <Figure
        label={t.liabilities}
        value={<WholeMoney value={data.liabilitiesTotal} currency={currency} locale={locale} />}
      />
      {data.attribution.byKind.map(row => (
        <Figure
          key={row.kind}
          label={kinds[row.kind]}
          value={<PrivateAmount>{signed(row.amount)}</PrivateAmount>}
          // Colour only for a real move; a zero stays ink.
          tone={!Math.round(row.amount ?? 0) ? undefined : (row.amount ?? 0) > 0 ? 'up' : 'down'}
          note={row.kind === 'money' ? savings : undefined}
        />
      ))}
      {/* A side figure left unknown for want of a rate says so beside the figures, not under
          the total, which counted everything it shows. */}
      {((data.savings?.missing.length ?? 0) > 0 || data.attribution.missing.length > 0) && (
        <Box sx={{ gridColumn: '1 / -1' }}>
          <RateGapNote template={t.savingsUnknown.value} gaps={data.savings?.missing ?? []} />
          <RateGapNote template={t.changeSplitUnknown.value} gaps={data.attribution.missing} />
        </Box>
      )}
    </Box>
  );
}
