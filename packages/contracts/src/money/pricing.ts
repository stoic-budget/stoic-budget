import { minorUnitsOf } from '../common/currency-minor-units';
import { roundHalfAwayFromZero, roundToScale } from './minor';

/**
 * The tax engine's core arithmetic.
 *
 * Pure functions over integer minor units: no database, no injection, no
 * state. Everything that can go wrong with a tax figure goes wrong here, so
 * this is the part that is exhaustively tested.
 */

export interface TaxInput {
  /**
   * The amount on the document, in minor units. Gross when the rate is
   * inclusive, net when it is not. Negative for refunds and credit notes.
   */
  amountMinor: number;
  /** Percentage points, e.g. `12` for 12%. */
  rate: number;
  /**
   * Whether `amountMinor` already contains the tax. Bank statements and
   * receipts are gross, so this is the common case.
   */
  isInclusive: boolean;
  /** Cross-border B2B: the buyer accounts for the tax, the seller charges none. */
  isReverseCharge?: boolean;
}

export interface TaxBreakdown {
  netMinor: number;
  /** Tax actually charged. Always zero under reverse charge. */
  taxMinor: number;
  grossMinor: number;
  /**
   * What the tax would have been. Equal to `taxMinor` in the ordinary case,
   * and the figure a reverse-charge return reports on both sides so that the
   * two entries cancel.
   */
  notionalTaxMinor: number;
}

function assertValid({ amountMinor, rate }: TaxInput): void {
  if (!Number.isInteger(amountMinor)) {
    throw new Error(`Amount must be whole minor units, got ${amountMinor}`);
  }

  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new Error(`Tax rate must be between 0 and 100, got ${rate}`);
  }
}

/**
 * Splits an amount into net, tax and gross.
 *
 * The two paths differ in which figure is known:
 *
 *   inclusive   tax = gross × rate / (100 + rate),  net = gross − tax
 *   exclusive   tax = net × rate / 100,             gross = net + tax
 *
 * Only the tax is rounded. The third figure is always derived by addition or
 * subtraction, never rounded independently — rounding both ends is how
 * `net + tax === gross` quietly stops holding, and a return built on top of
 * that fails to reconcile by a few units with no obvious cause.
 */
export function computeTax(input: TaxInput): TaxBreakdown {
  assertValid(input);

  const { amountMinor, rate, isInclusive, isReverseCharge = false } = input;

  // Under reverse charge the invoice carries no tax at all, so the amount is
  // the net figure whatever the rate's inclusive flag says — there is nothing
  // inside it to extract.
  if (isReverseCharge) {
    return {
      netMinor: amountMinor,
      taxMinor: 0,
      grossMinor: amountMinor,
      notionalTaxMinor: roundHalfAwayFromZero((amountMinor * rate) / 100),
    };
  }

  const taxMinor = isInclusive
    ? roundHalfAwayFromZero((amountMinor * rate) / (100 + rate))
    : roundHalfAwayFromZero((amountMinor * rate) / 100);

  const netMinor = isInclusive ? amountMinor - taxMinor : amountMinor;
  const grossMinor = isInclusive ? amountMinor : amountMinor + taxMinor;

  return { netMinor, taxMinor, grossMinor, notionalTaxMinor: taxMinor };
}

/** How a line is taxed: what decides the group it is rounded in. */
export interface LineTaxing {
  rate: number;
  isInclusive: boolean;
  isReverseCharge: boolean;
}

/**
 * Rounds the tax of each rate once, on the group's summed base, as EN 16931
 * does (BR-CO-17) and as the e-invoice writes it, then spreads the cent the
 * group rounding moved over its lines, so the lines add up to the group.
 * Rounding every line on its own made the books and the PDF a cent off the
 * XML: three lines of 10.00 including 19 % are 4.79 of tax, not 3 × 1.60.
 *
 * With net prices the nets stay and the tax moves. With tax-inclusive prices
 * the totals the client was quoted always stay: the net moves to the one whose
 * rounded tax brings the same total back, and where none exists (a few gross
 * amounts cannot be reached at a given rate) the lines keep their own rounding.
 */
export function roundByRateGroup<T extends TaxBreakdown>(
  lines: T[],
  taxing: LineTaxing[],
  version = 1,
): T[] {
  // Version 1 (issued before the money core) rounds a half cent up; later ones away from zero.
  const round = version >= 2 ? roundHalfAwayFromZero : Math.round;
  const result = lines.map(line => ({ ...line }));
  const groups = new Map<string, number[]>();
  lines.forEach((_, index) => {
    const tax = taxing[index];
    if (tax.isReverseCharge || tax.rate === 0) return;
    const key = `${tax.rate}:${tax.isInclusive}`;
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });
  for (const indexes of groups.values()) {
    const { rate, isInclusive } = taxing[indexes[0]];
    const sum = (field: 'netMinor' | 'grossMinor') =>
      indexes.reduce((total, index) => total + result[index][field], 0);
    if (isInclusive) {
      // The prices the client was quoted stay. Where no net brings the quoted
      // total back with its tax rounded once, the lines keep their own rounding.
      const net = inclusiveNet(sum('grossMinor'), rate, round);
      if (net === null) continue;
      spread(result, indexes, 'netMinor', net - sum('netMinor'));
    } else {
      const tax = round((sum('netMinor') * rate) / 100);
      spread(result, indexes, 'grossMinor', sum('netMinor') + tax - sum('grossMinor'));
    }
    for (const index of indexes) {
      result[index].taxMinor = result[index].grossMinor - result[index].netMinor;
      result[index].notionalTaxMinor = result[index].taxMinor;
    }
  }
  return result;
}

/** The net whose tax, rounded once, adds back up to `gross`; null when none does. */
function inclusiveNet(
  gross: number,
  rate: number,
  round: (value: number) => number,
): number | null {
  const guess = round((gross * 100) / (100 + rate));
  for (const step of [0, -1, 1, -2, 2]) {
    const net = guess + step;
    if (net + round((net * rate) / 100) === gross) return net;
  }
  return null;
}

/** Moves `cents` across the group's lines, one at a time, largest lines first. */
function spread(
  lines: TaxBreakdown[],
  indexes: number[],
  field: 'netMinor' | 'grossMinor',
  cents: number,
): void {
  if (cents === 0) return;
  const order = [...indexes].sort((a, b) => Math.abs(lines[b][field]) - Math.abs(lines[a][field]));
  const step = Math.sign(cents);
  for (let left = Math.abs(cents), at = 0; left > 0; left -= 1, at += 1) {
    lines[order[at % order.length]][field] += step;
  }
}

/** The fields a priced line needs: what it is worth before tax. */
export interface PriceableLine {
  quantity: number | string;
  unitPrice: number | string;
  /** Discount (negative) or surcharge (positive) on quantity × unit price, in percent. */
  adjustmentPercent?: number | string | null;
}

/**
 * The first pricing version that prices a zero-decimal currency (yen, won, dong)
 * in whole units (#1216). Versions 1 and 2 keep counting such a currency in
 * hundredths, so a document issued under them never changes.
 */
export const WHOLE_UNIT_PRICING_VERSION = 3;

/**
 * The decimals a document's lines are rounded and priced to: none for a
 * zero-decimal currency under version 3 or later, two for everything else, as
 * every document before it was.
 */
export const pricingDecimalsOf = (currency: string | null | undefined, version: number): 0 | 2 =>
  version >= WHOLE_UNIT_PRICING_VERSION && minorUnitsOf(currency) === 0 ? 0 : 2;

/** Rounds to `decimals` (0 or 2): hundredths as always, or half away from zero to a whole unit. */
export function roundPriced(value: number, decimals: 0 | 2 = 2): number {
  return decimals === 0
    ? roundHalfAwayFromZero(Number(value.toPrecision(15))) || 0
    : roundToScale(value);
}

/** Quantity × unit price, before any line discount or surcharge, rounded to cents (or whole units). */
export function lineBaseAmount(item: PriceableLine, decimals: 0 | 2 = 2): number {
  return roundPriced(Number(item.quantity) * Number(item.unitPrice), decimals);
}

/** The signed adjustment in money: negative for a discount, rounded to cents (or whole units). */
export function lineAdjustmentAmount(item: PriceableLine, decimals: 0 | 2 = 2): number {
  const percent = Number(item.adjustmentPercent ?? 0);
  return percent ? roundPriced((lineBaseAmount(item, decimals) * percent) / 100, decimals) : 0;
}

/**
 * The line amount after its discount or surcharge, rounded to cents. EN 16931
 * has the line net = quantity × price − allowances + charges (BR-LIN-04), each
 * allowance or charge rounded on its own, so the adjustment is rounded and
 * then applied — the same figure the e-invoice states.
 */
export function lineAmount(item: PriceableLine, decimals: 0 | 2 = 2): number {
  const base = lineBaseAmount(item, decimals);
  return roundPriced(base + lineAdjustmentAmount(item, decimals), decimals);
}

/**
 * Prices every line, then rounds the tax of each rate once. The one place both
 * the server (books, PDF, e-invoice) and the invoice form's preview do it, so
 * what the form shows is what is saved.
 *
 * Amounts go in and come out in hundredths whatever the document's decimals:
 * with `decimals` 0 the work is done in whole units (each line a multiple of
 * 100 on the way in) and scaled back, so everything downstream (books, totals,
 * XML) keeps reading hundredths.
 */
export function priceLineAmounts(
  lines: Array<{ amountMinor: number } & LineTaxing>,
  version = 2,
  decimals: 0 | 2 = 2,
): TaxBreakdown[] {
  const unit = decimals === 0 ? 100 : 1;
  const priced = lines.map(line => computeTax({ ...line, amountMinor: line.amountMinor / unit }));
  return roundByRateGroup(priced, lines, version).map(line => ({
    netMinor: line.netMinor * unit,
    taxMinor: line.taxMinor * unit,
    grossMinor: line.grossMinor * unit,
    notionalTaxMinor: line.notionalTaxMinor * unit,
  }));
}
