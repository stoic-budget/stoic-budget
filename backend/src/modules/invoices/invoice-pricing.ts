import type { EntityManager } from 'typeorm';
import { In } from 'typeorm';
import { fromMinor, roundToScale, toMinor } from '../../common/utils/money.util';
import { TaxRate } from '../../entities/tax-rate.entity';
import { computeTax, type TaxBreakdown } from '../tax/tax-calculation';
import type { InvoiceDocumentLine } from './invoice-document';
import { roundByRateGroup } from './invoice-tax-groups';

export interface LineTaxRate {
  rate: number;
  name: string;
  isReverseCharge: boolean;
  kind: TaxRate['kind'];
}

export type PricedLine = TaxBreakdown & { categoryId: string | null };

/** Any line that carries money: an invoice's or a credit note's. */
export interface PricableLine {
  description: string;
  quantity: number | string;
  unitPrice: number | string;
  taxRateId: string | null;
  categoryId: string | null;
  /** Discount (negative) or surcharge (positive) on quantity × unit price, in percent. */
  adjustmentPercent?: number | string | null;
}

/** Quantity × unit price, before any line discount or surcharge, rounded to cents. */
export function lineBaseAmount(item: PricableLine): number {
  return round2(Number(item.quantity) * Number(item.unitPrice));
}

/**
 * The line amount after its discount or surcharge, rounded to cents. EN 16931
 * has the line net = quantity × price − allowances + charges (BR-LIN-04), each
 * allowance or charge rounded on its own, so the adjustment is rounded and
 * then applied — the same figure the e-invoice states.
 */
export function lineAmount(item: PricableLine): number {
  return round2(lineBaseAmount(item) + lineAdjustmentAmount(item));
}

/** The signed adjustment in money: negative for a discount, rounded to cents. */
export function lineAdjustmentAmount(item: PricableLine): number {
  const percent = Number(item.adjustmentPercent ?? 0);
  return percent ? round2((lineBaseAmount(item) * percent) / 100) : 0;
}

function round2(value: number): number {
  return roundToScale(Number(value));
}

export async function taxRatesByLineItems(
  manager: EntityManager,
  lineItems: PricableLine[],
): Promise<Map<string, LineTaxRate>> {
  const taxRateIds = [
    ...new Set(lineItems.map(item => item.taxRateId).filter((id): id is string => !!id)),
  ];
  if (taxRateIds.length === 0) {
    return new Map();
  }
  const taxRates = await manager.getRepository(TaxRate).findBy({ id: In(taxRateIds) });
  return new Map(
    taxRates.map(rate => [
      rate.id,
      {
        rate: Number(rate.rate),
        name: rate.name,
        isReverseCharge: rate.isReverseCharge,
        kind: rate.kind,
      },
    ]),
  );
}

/**
 * Splits every line into net, tax and gross — once, for both the totals the
 * client sees and the legs the ledger books, so the two cannot drift.
 *
 * The arithmetic is `computeTax`, the same engine the rest of the system uses:
 * it is the only place that knows how to extract tax from a tax-inclusive
 * price and that a reverse-charged supply carries none.
 */
/** How an invoice was priced: 1 before the money core (half cents round up), 2 after (away from zero). */
export const PRICING_VERSION = 2;

export async function priceLines(
  manager: EntityManager,
  lineItems: PricableLine[],
  pricesIncludeTax: boolean,
  version = 1,
): Promise<PricedLine[]> {
  const rateById = await taxRatesByLineItems(manager, lineItems);
  const taxing = lineItems.map(item => {
    const rate = item.taxRateId ? rateById.get(item.taxRateId) : undefined;
    return {
      rate: rate?.rate ?? 0,
      // With no tax rate on the line there is nothing to extract, whatever
      // the invoice says about its prices.
      isInclusive: Boolean(rate) && pricesIncludeTax,
      isReverseCharge: rate?.isReverseCharge ?? false,
    };
  });
  const priced = lineItems.map((item, index) => ({
    ...computeTax({ amountMinor: toMinor(lineAmount(item)), ...taxing[index] }),
    categoryId: item.categoryId,
  }));
  // Tax is rounded once per rate, as the e-invoice does: the books, the PDF and
  // the XML then show the same total.
  return roundByRateGroup(priced, taxing, version);
}

/** Every figure the document prints for a line, including its tax rate. */
export async function documentLines(
  manager: EntityManager,
  lineItems: PricableLine[],
  pricesIncludeTax: boolean,
  version = 1,
): Promise<InvoiceDocumentLine[]> {
  const rateById = await taxRatesByLineItems(manager, lineItems);
  const priced = await priceLines(manager, lineItems, pricesIncludeTax, version);
  return lineItems.map((item, index) => {
    const rate = item.taxRateId ? rateById.get(item.taxRateId) : undefined;
    const line = priced[index];
    return {
      description: item.description,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      adjustmentPercent: Number(item.adjustmentPercent ?? 0) || null,
      taxRatePercent: rate ? rate.rate : null,
      taxRateName: rate?.name ?? null,
      isReverseCharge: rate?.isReverseCharge ?? false,
      netAmount: fromMinor(line.netMinor),
      taxAmount: fromMinor(line.taxMinor),
      grossAmount: fromMinor(line.grossMinor),
    };
  });
}

/** What the lines add up to: net, tax and gross, in major units. */
export function totalsOf(priced: PricedLine[]): {
  subtotal: number;
  taxTotal: number;
  total: number;
} {
  const sums = priced.reduce(
    (acc, line) => ({
      netMinor: acc.netMinor + line.netMinor,
      taxMinor: acc.taxMinor + line.taxMinor,
      grossMinor: acc.grossMinor + line.grossMinor,
    }),
    { netMinor: 0, taxMinor: 0, grossMinor: 0 },
  );
  return {
    subtotal: fromMinor(sums.netMinor),
    taxTotal: fromMinor(sums.taxMinor),
    total: fromMinor(sums.grossMinor),
  };
}

/** What lines priced together add up to: the totals an invoice stores. */
export async function totalsFor(
  manager: EntityManager,
  lineItems: PricableLine[],
  pricesIncludeTax: boolean,
  version = 1,
): Promise<ReturnType<typeof totalsOf>> {
  return totalsOf(await priceLines(manager, lineItems, pricesIncludeTax, version));
}

/**
 * Lines of several invoices (a credit note's), each invoice's priced on its
 * own: tax rounded per rate across two invoices would move a cent from one
 * invoice's credit to the other's.
 */
export async function priceEach(
  manager: EntityManager,
  groups: Array<{ lines: PricableLine[] }>,
  pricesIncludeTax: boolean,
  version = 1,
): Promise<PricedLine[]> {
  const priced = await Promise.all(
    groups.map(group => priceLines(manager, group.lines, pricesIncludeTax, version)),
  );
  return priced.flat();
}

/** A document's own way of pricing: its tax mode and the version of the rules it was issued under. */
interface PricedDocument {
  pricesIncludeTax: boolean;
  pricingVersion: number;
}

export const docPriced = (manager: EntityManager, lineItems: PricableLine[], doc: PricedDocument) =>
  priceLines(manager, lineItems, doc.pricesIncludeTax, doc.pricingVersion);

export const docLines = (manager: EntityManager, lineItems: PricableLine[], doc: PricedDocument) =>
  documentLines(manager, lineItems, doc.pricesIncludeTax, doc.pricingVersion);

export const docTotals = (manager: EntityManager, lineItems: PricableLine[], doc: PricedDocument) =>
  totalsFor(manager, lineItems, doc.pricesIncludeTax, doc.pricingVersion);

/** Net amount and tax, per line item, for the ledger's accrual legs. */
export async function postingLinesOf(
  manager: EntityManager,
  doc: PricedDocument,
  lineItems: PricableLine[],
): Promise<Array<{ amount: number; taxAmount: number; categoryId: string | null }>> {
  const priced = await docPriced(manager, lineItems, doc);
  return priced.map(line => ({
    amount: fromMinor(line.netMinor),
    taxAmount: fromMinor(line.taxMinor),
    categoryId: line.categoryId,
  }));
}
