import { roundToScale } from '../../common/utils/money.util';
import type { CryptoGains } from '../../contracts';
import { type AwaitingRow, gaps } from './crypto-awaiting-rate';
import type { Disposal, LotEvent } from './crypto-lots';

/** A sale as reported: its figures are null while a waiting row of the coin could change them. */
export type ReportedDisposal = Omit<Disposal, 'proceeds' | 'cost' | 'gain'> & {
  proceeds: number | null;
  cost: number | null;
  gain: number | null;
};

type Range = { from?: string; to?: string };

/** A waiting row that is not plainly an acquisition: it may be a sale missing from the report. */
const maySell = (row: AwaitingRow) => row.side !== 'income' && !(row.entry && row.entry.amount > 0);

/**
 * The sales of a period with the rows still waiting for a rate taken into account. First-in,
 * first-out: a waiting purchase or sale changes what every later sale of that coin consumed,
 * and a waiting sale is itself missing from the period's totals.
 */
export function awaitingGains(
  disposals: Disposal[],
  rows: AwaitingRow[],
  range: Range,
): {
  disposals: ReportedDisposal[];
  /** The waiting rows the report depends on. */
  causes: AwaitingRow[];
  /** One of them may be a sale of the period that the report does not hold. */
  saleMissing: boolean;
} {
  const affects = (row: AwaitingRow, sale: Disposal) =>
    row.asset === sale.asset && row.day <= sale.date;
  const missingSales = rows.filter(
    row =>
      maySell(row) && (!range.from || row.day >= range.from) && (!range.to || row.day <= range.to),
  );
  return {
    disposals: disposals.map(sale =>
      rows.some(row => affects(row, sale))
        ? {
            ...sale,
            // Coins no purchase backed may be covered by the waiting one.
            proceeds: sale.uncoveredAmount > 0 ? null : sale.proceeds,
            cost: null,
            gain: null,
            acquiredOn: null,
            heldDays: null,
            costIncomplete: true,
          }
        : sale,
    ),
    causes: rows.filter(
      row => missingSales.includes(row) || disposals.some(sale => affects(row, sale)),
    ),
    saleMissing: missingSales.length > 0,
  };
}

/** The currencies the waiting rows lack, as a response names them; nothing without such rows. */
export function awaitingNotes(causes: AwaitingRow[]) {
  if (causes.length === 0) return {};
  const missing = gaps(causes);
  return { missingRates: missing.map(gap => gap.currency), missing };
}

/** The period's totals; null where a waiting row leaves one unknown. */
export function gainTotals(
  disposals: ReportedDisposal[],
  saleMissing: boolean,
): Pick<CryptoGains, 'proceeds' | 'cost' | 'gain'> {
  const total = (pick: (sale: ReportedDisposal) => number | null): number | null => {
    const figures = disposals.map(pick);
    if (saleMissing || figures.some(figure => figure === null)) return null;
    return roundToScale(figures.reduce<number>((sum, figure) => sum + (figure ?? 0), 0));
  };
  return {
    proceeds: total(sale => sale.proceeds),
    cost: total(sale => sale.cost),
    gain: total(sale => sale.gain),
  };
}

/**
 * Which waiting rows bear on one owner's sales: their own wallets', and every row of a coin
 * that moved between owners, whose lots one owner takes from another.
 */
export function rowsOfOwner(
  wallets: Array<{ connectedByUserId?: string | null; awaitingRate?: AwaitingRow[] | null }>,
  events: LotEvent[],
  owner: string | null,
): AwaitingRow[] {
  const carried = new Set(events.filter(event => event.carryTo).map(event => event.asset));
  return wallets.flatMap(wallet =>
    (wallet.awaitingRate ?? []).filter(
      row => (wallet.connectedByUserId ?? null) === owner || carried.has(row.asset),
    ),
  );
}
