import type React from 'react';
import type { KpiSectionId } from './overview-layout';
import { KpiCard } from './ui';

/** The three money tiles while a currency has no rate: a dash each, never a partial sum. */
export function unratedKpiTiles(
  labels: { income: string; spent: string; net: string; netCaption: string },
  caption: string,
): Record<KpiSectionId, React.ReactNode> {
  const tile = (label: string) => (
    <KpiCard label={label} value="—" tone="neutral" caption={caption} />
  );
  return {
    'kpi-income': tile(labels.income),
    'kpi-spent': tile(labels.spent),
    'kpi-net': <KpiCard label={labels.net} value="—" tone="neutral" caption={labels.netCaption} />,
  };
}
