import type { CryptoDisposal } from '../hooks/useCrypto';

/** Dust reads "1e-7" as a JavaScript number; a spreadsheet wants "0.0000001". */
const plain = <T extends number | string>(value: T): T | string =>
  /e/i.test(String(value))
    ? Number(value).toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 })
    : value;

/**
 * The gains report as CSV. What no purchase backs travels with the row: a return
 * built from this file must not read a missing cost as a zero one. A sale with
 * no price for its day leaves its figures empty rather than at zero (#692).
 */
export function gainsCsv(disposals: readonly CryptoDisposal[]): string {
  const header = [
    'asset',
    'sold',
    'acquired',
    'amount',
    'proceeds',
    'cost',
    'gain',
    'heldDays',
    'uncoveredAmount',
    'uncoveredProceeds',
  ];
  const rows = disposals.map(disposal => {
    const figure = (value: number | null): number | string =>
      disposal.proceedsUnknown || value === null ? '' : plain(value);
    return [
      disposal.asset,
      disposal.date,
      disposal.acquiredOn ?? '',
      plain(disposal.amount),
      figure(disposal.proceeds),
      figure(disposal.cost),
      figure(disposal.gain),
      disposal.heldDays ?? '',
      plain(disposal.uncoveredAmount),
      plain(disposal.uncoveredProceeds),
    ].join(',');
  });
  return [header.join(','), ...rows].join('\n');
}
