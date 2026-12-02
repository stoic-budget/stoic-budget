import type { CryptoDisposal } from '../hooks/useCrypto';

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
    const figure = (value: number): number | string => (disposal.proceedsUnknown ? '' : value);
    return [
      disposal.asset,
      disposal.date,
      disposal.acquiredOn ?? '',
      disposal.amount,
      figure(disposal.proceeds),
      figure(disposal.cost),
      figure(disposal.gain),
      disposal.heldDays ?? '',
      disposal.uncoveredAmount,
      disposal.uncoveredProceeds,
    ].join(',');
  });
  return [header.join(','), ...rows].join('\n');
}
