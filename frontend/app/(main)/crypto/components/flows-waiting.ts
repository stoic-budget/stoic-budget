import type { CryptoSummary } from '../hooks/useCrypto';

type Side = NonNullable<CryptoSummary['flowsWaiting']>['income'];

/**
 * What an income or expense figure lacks while imported rows wait: "Without TON: choose the
 * coin", "Without ZZQ: no price yet". Undefined when nothing on that side waits.
 */
export function flowsWaitingHint(
  side: Side | undefined,
  labels: { waitsForCoin: string; waitsForPrice: string },
): string | undefined {
  if (!side || side.length === 0) return undefined;
  const assets = (waitsFor: 'coin' | 'price') =>
    side.filter(item => item.waitsFor === waitsFor).map(item => item.asset);
  return [
    [assets('coin'), labels.waitsForCoin] as const,
    [assets('price'), labels.waitsForPrice] as const,
  ]
    .filter(([list]) => list.length > 0)
    .map(([list, label]) => label.replace('{{assets}}', list.join(', ')))
    .join(' · ');
}
