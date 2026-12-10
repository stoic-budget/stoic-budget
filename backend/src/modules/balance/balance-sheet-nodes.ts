import { roundToScale } from '../../common/utils/money.util';
import type { BalanceAccountNode } from '../../contracts';
import type { BalanceSnapshot } from '../../entities';
import {
  type CurrencyConverter,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';

/**
 * Fills each line's amount, bottom up. No rate, no total: a line holding an amount in a currency
 * without one is null, as is every section above it. A typed line also keeps what was typed, in
 * its own currency, so the page shows that and a save cannot write a 0 over it.
 */
export function fillAmounts(
  roots: BalanceAccountNode[],
  input: {
    /** What the computed lines add up to, by code; null while a row of one has no rate. */
    computed: Map<string, number | null>;
    snapshots: Map<string, BalanceSnapshot>;
    converter: CurrencyConverter;
    currency: string;
    date: string;
    /** Lines whose stored balance leaves out a holding with no rate. */
    unknown?: ReadonlySet<string>;
  },
): void {
  const { computed, snapshots, converter, currency, date, unknown } = input;

  const typed = (node: Mutable): number | null => {
    if (unknown?.has(node.id)) return null;
    const snapshot = snapshots.get(node.id);
    if (!snapshot) return 0;
    const amount = Number(snapshot.amount) || 0;
    const own = normalizeCurrencyCode(snapshot.currency || currency);
    const converted = converter.convert(amount, own, date);
    if (amount === 0 || converter.hasRate(own, date)) return converted;
    node.entered = { amount, currency: own };
    return null;
  };

  const fill = (node: Mutable): number | null => {
    let amount: number | null = 0;
    if (node.children.length > 0) {
      for (const child of [...node.children].sort((a, b) => a.position - b.position)) {
        const part = fill(child as Mutable);
        amount = amount === null || part === null ? null : amount + part;
      }
    } else if (node.isAutoComputed) {
      const own = computed.get(node.code);
      amount = own === undefined ? 0 : own;
    } else {
      amount = typed(node);
    }
    node.amount = amount === null ? null : roundToScale(amount, currency);
    return node.amount;
  };

  for (const root of roots) fill(root as Mutable);
}

type Mutable = { -readonly [Key in keyof BalanceAccountNode]: BalanceAccountNode[Key] };
