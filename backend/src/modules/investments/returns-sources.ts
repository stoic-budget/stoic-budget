import { roundToScale } from '../../common/utils/money.util';
import type { ReturnsFlag, ReturnsFlagCode, ReturnsSource } from '../../contracts';
import { InvestmentPriceSource } from '../../entities/investment-holding.entity';
import { isoDate, shiftDays } from '../balance/snapshot-series';
import type { CryptoHoldingsService } from '../crypto/crypto-holdings.service';
import type { ValuedInvestmentFlow } from './investment-flows.service';
import type { MetalsService } from './metals.service';

/** A line of the balance sheet with a value history and dated flows behind it. */
export interface TrackedSource {
  kind: 'account' | 'metals';
  id: string;
  name: string;
  accountId: string | null;
  /** Null while a holding has no rate. */
  liveValue: number | null;
  flows: Array<Pick<ValuedInvestmentFlow, 'date' | 'value' | 'kind' | 'unrated'>>;
  /**
   * The money the holdings' trades moved, when `flows` are linked bank rows
   * instead (the trades then are not flows of their own); absent otherwise.
   */
  tradeMoves?: Array<Pick<ValuedInvestmentFlow, 'date' | 'value' | 'kind'>>;
  /** Flags that keep the source out of the return. */
  blockers: ReturnsFlagCode[];
  /** Flags worth saying that leave the figures standing. */
  notes: ReturnsFlagCode[];
}

type MetalsSummary = Awaited<ReturnType<MetalsService['getSummary']>>;
type CryptoHoldings = Awaited<ReturnType<CryptoHoldingsService['getHoldings']>>;

/** An automatic quote older than this is stale: the free sources quote daily. */
const STALE_AUTO_PRICE_DAYS = 3;
/** A price typed in by hand is worth a reminder once it is a month old. */
const STALE_MANUAL_PRICE_DAYS = 30;

/**
 * The metals line. A lot's cost went in on the day it was bought, and so
 * did the cost of every piece since sold; a sale's proceeds came out.
 */
export function metalsSource(
  metals: MetalsSummary,
  today: string,
  flags: ReturnsFlag[],
): TrackedSource | null {
  if (metals.lots.length === 0 && metals.sales.length === 0) {
    return null;
  }
  const id = metals.accountId ?? 'metals';
  const metalFlows: TrackedSource['flows'] = [];
  const missingCost: string[] = [];
  let missingRate = false;
  // What was paid or got back has no rate (a lot with no rate for its value alone is not that).
  let unratedMoves = false;
  for (const lot of metals.lots) {
    // No rate: what the metals are worth is unknown, and so is their return. A cost that
    // has its rate still went in, even when only the value lacks one.
    const costUnrated = lot.costTotal != null && lot.cost === null;
    unratedMoves ||= costUnrated;
    missingRate ||= lot.noRate || costUnrated;
    if (costUnrated) {
      continue;
    }
    if (lot.cost === null || !lot.acquiredOn) {
      missingCost.push(lot.name);
    } else {
      metalFlows.push({ date: lot.acquiredOn, value: lot.cost, kind: 'contribution' });
    }
  }
  for (const sale of metals.sales) {
    // The pieces sold were bought once too: their cost went in when they did.
    if (sale.costNoRate) {
      missingRate = true;
      unratedMoves = true;
    } else if (sale.costBasis === null || !sale.acquiredOn) {
      missingCost.push(sale.lotName);
    } else {
      metalFlows.push({ date: sale.acquiredOn, value: sale.costBasis, kind: 'contribution' });
    }
    if (sale.proceeds === null) {
      missingRate = true;
      unratedMoves = true;
      continue;
    }
    metalFlows.push({ date: sale.soldOn, value: sale.proceeds, kind: 'withdrawal' });
  }
  if (unratedMoves) {
    // What was moved is unknown, so the line shows no money in and no gain.
    metalFlows.push({ date: today, value: 0, kind: 'contribution', unrated: true });
  }
  const blockers: ReturnsFlagCode[] = [];
  if (missingRate) {
    // A lot or a sale's proceeds with no rate: the return cannot be measured, the fix is a rate.
    blockers.push('missing_fx');
    const currencies = metals.missing?.map(gap => gap.currency).join(', ');
    flags.push({ code: 'missing_fx', sourceId: id, detail: currencies || 'metals' });
  }
  if (missingCost.length > 0) {
    blockers.push('metal_cost_missing');
    flags.push({
      code: 'metal_cost_missing',
      sourceId: id,
      detail: [...new Set(missingCost)].join(', '),
    });
  }
  return {
    kind: 'metals',
    id,
    name: 'metals',
    accountId: metals.accountId,
    liveValue: metals.value,
    flows: metalFlows,
    blockers,
    notes: priceNotes(metals.lots, id, today, flags),
  };
}

/**
 * The crypto line, measured over its whole history and kept out of the
 * return: staking rewards, airdrops and coins from wallets Seneca does not
 * see arrive as purchases, so the dated flows a period return needs are not
 * trustworthy, while the cost basis of what is held still is.
 */
export function cryptoSource({
  holdings,
  unpriced,
  realizedClosed = 0,
  closedBasisIncomplete = false,
  missingRates = [],
  waiting = [],
}: CryptoHoldings): { row: ReturnsSource | null; flags: ReturnsFlag[] } | null {
  // `null` is a gain still waiting for a rate: the line stays, as a dash.
  if (holdings.length === 0 && unpriced.length === 0 && realizedClosed === 0) {
    return null;
  }
  // No USD rate to the workspace currency: the row has no value, so none is shown, and the
  // page says which rate is missing (#787).
  if (missingRates.length > 0) {
    return {
      row: null,
      flags: missingRates.map(detail => ({ code: 'missing_fx' as const, detail })),
    };
  }

  const value = roundToScale(holdings.reduce((sum, holding) => sum + (holding.value ?? 0), 0));
  const costHeld = holdings.reduce((sum, holding) => sum + (holding.cost ?? 0), 0);
  // A coin sold to the last unit is no holding, but its gain was made (#655).
  // While a row waits for a rate, what was taken out is unknown, and so is what stays invested.
  const realized =
    realizedClosed === null || holdings.some(holding => holding.realized === null)
      ? null
      : holdings.reduce((sum, holding) => sum + (holding.realized ?? 0), realizedClosed);
  const netInvested = realized === null ? null : roundToScale(costHeld - realized);

  const codes: ReturnsFlagCode[] = ['crypto_not_in_return'];
  if (
    closedBasisIncomplete ||
    holdings.some(holding => holding.basisIncomplete || holding.cost === null)
  ) {
    codes.push('crypto_basis_incomplete');
  }
  if (unpriced.length > 0) {
    codes.push('crypto_unpriced');
  }

  return {
    row: {
      kind: 'crypto',
      id: 'crypto',
      name: 'crypto',
      scope: 'all_time',
      startValue: 0,
      endValue: value,
      contributions: netInvested,
      withdrawals: 0,
      income: 0,
      gain: netInvested === null ? null : roundToScale(value - netInvested),
      returnPercent: null,
      includedInReturn: false,
      flags: codes,
    },
    flags: [
      ...codes.map(code =>
        code === 'crypto_unpriced'
          ? { code, sourceId: 'crypto', detail: unpriced.map(entry => entry.asset).join(', ') }
          : { code, sourceId: 'crypto' },
      ),
      // A movement not stored yet: what was paid in and gained is unknown until it has a rate.
      ...waiting.map(gap => ({
        code: 'missing_fx' as const,
        sourceId: 'crypto',
        detail: gap.currency,
      })),
    ],
  };
}

/** Prices the figures stand on that may no longer be true. */
export function priceNotes(
  holdings: ReadonlyArray<{
    name: string;
    priceSource: `${InvestmentPriceSource}`;
    pricedAt: Date | string | null;
  }>,
  sourceId: string,
  today: string,
  flags: ReturnsFlag[],
): ReturnsFlagCode[] {
  const codes = new Set<ReturnsFlagCode>();
  for (const holding of holdings) {
    const priced = holding.pricedAt ? isoDate(new Date(holding.pricedAt)) : null;
    const auto = holding.priceSource === InvestmentPriceSource.AUTO;
    const limit = shiftDays(today, -(auto ? STALE_AUTO_PRICE_DAYS : STALE_MANUAL_PRICE_DAYS));
    if (priced && priced >= limit) {
      continue;
    }
    const code = auto ? 'stale_price' : 'manual_price';
    codes.add(code);
    flags.push({ code, sourceId, detail: holding.name });
  }
  return [...codes];
}

export function dedupe(flags: ReturnsFlag[]): ReturnsFlag[] {
  const seen = new Set<string>();
  return flags.filter(flag => {
    const key = `${flag.code}|${flag.sourceId ?? ''}|${flag.detail ?? ''}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** The money core's rounding, under the name this module's callers use. */
export { roundToScale as round2 } from '../../common/utils/money.util';
