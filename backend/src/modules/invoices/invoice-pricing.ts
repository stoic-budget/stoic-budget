import type { EntityManager } from 'typeorm';
import { In } from 'typeorm';
import { fromMinor, toMinor } from '../../common/utils/money.util';
import {
  lineAdjustmentAmount,
  lineAmount,
  lineBaseAmount,
  priceLineAmounts,
  pricingDecimalsOf,
  WHOLE_UNIT_PRICING_VERSION,
} from '../../contracts/money/pricing';
import { TaxRate } from '../../entities/tax-rate.entity';
import type { TaxBreakdown } from '../tax/tax-calculation';
import type { InvoiceDocumentLine } from './invoice-document';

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

export { lineAdjustmentAmount, lineAmount, lineBaseAmount };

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
/**
 * How an invoice was priced: 1 before the money core (half cents round up), 2 after (away from
 * zero), 3 from whole-yen pricing (#1216: a zero-decimal currency is priced in whole units).
 */
export const PRICING_VERSION = WHOLE_UNIT_PRICING_VERSION;

export async function priceLines(
  manager: EntityManager,
  lineItems: PricableLine[],
  pricesIncludeTax: boolean,
  version = 1,
  decimals: 0 | 2 = 2,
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
  // Tax is rounded once per rate, as the e-invoice does: the books, the PDF and
  // the XML then show the same total.
  const priced = priceLineAmounts(
    lineItems.map((item, index) => ({
      amountMinor: toMinor(lineAmount(item, decimals)),
      ...taxing[index],
    })),
    version,
    decimals,
  );
  return priced.map((line, index) => ({ ...line, categoryId: lineItems[index].categoryId }));
}

/** Every figure the document prints for a line, including its tax rate. */
export async function documentLines(
  manager: EntityManager,
  lineItems: PricableLine[],
  pricesIncludeTax: boolean,
  version = 1,
  decimals: 0 | 2 = 2,
): Promise<InvoiceDocumentLine[]> {
  const rateById = await taxRatesByLineItems(manager, lineItems);
  const priced = await priceLines(manager, lineItems, pricesIncludeTax, version, decimals);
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
  decimals: 0 | 2 = 2,
): Promise<ReturnType<typeof totalsOf>> {
  return totalsOf(await priceLines(manager, lineItems, pricesIncludeTax, version, decimals));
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
  decimals: 0 | 2 = 2,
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
  currency: string;
}

/** The decimals a document's lines are priced to: whole units for a new yen document, else cents. */
export const docDecimals = (doc: Pick<PricedDocument, 'currency' | 'pricingVersion'>): 0 | 2 =>
  pricingDecimalsOf(doc.currency, doc.pricingVersion);

export const docPriced = (manager: EntityManager, lineItems: PricableLine[], doc: PricedDocument) =>
  priceLines(manager, lineItems, doc.pricesIncludeTax, doc.pricingVersion, docDecimals(doc));

export const docEach = (
  manager: EntityManager,
  groups: Array<{ lines: PricableLine[] }>,
  doc: PricedDocument,
) => priceEach(manager, groups, doc.pricesIncludeTax, doc.pricingVersion, docDecimals(doc));

export const docLines = (manager: EntityManager, lineItems: PricableLine[], doc: PricedDocument) =>
  documentLines(manager, lineItems, doc.pricesIncludeTax, doc.pricingVersion, docDecimals(doc));

export const docTotals = (manager: EntityManager, lineItems: PricableLine[], doc: PricedDocument) =>
  totalsFor(manager, lineItems, doc.pricesIncludeTax, doc.pricingVersion, docDecimals(doc));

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
