import type { EntityManager } from 'typeorm';
import { fromMinor } from '../../common/utils/money.util';
import type { Client } from '../../entities/client.entity';
import { VatStatus } from '../../entities/workspace.entity';
import type { XRechnungInput } from '../e-invoices/xrechnung-writer';
import { type PricableLine, priceEach, taxRatesByLineItems } from './invoice-pricing';
import { categoryOf } from './invoice-vat-category';

/**
 * Each line's net, VAT, category and rate, priced as the stored totals were:
 * in `runs` of consecutive lines, each on its own (a credit note's lines per
 * invoice credited), so the e-invoice states the figures the PDF and the books do.
 */
export async function eInvoiceLines(
  manager: EntityManager,
  pricesIncludeTax: boolean,
  lineItems: Array<PricableLine & { unitCode?: string | null }>,
  client: Client | null,
  vatStatus: VatStatus,
  runs: number[] = [lineItems.length],
  version = 1,
  decimals: 0 | 2 = 2,
): Promise<{ lines: XRechnungInput['lines']; untaxed: boolean }> {
  const rateById = await taxRatesByLineItems(manager, lineItems);
  const price = (items: PricableLine[]) => {
    const groups = runs.map((size, index) => {
      const start = runs.slice(0, index).reduce((sum, run) => sum + run, 0);
      return { lines: items.slice(start, start + size) };
    });
    return priceEach(manager, groups, pricesIncludeTax, version, decimals);
  };
  const priced = await price(lineItems);
  // The same lines without their discounts or surcharges: the difference in
  // net is the adjustment the e-invoice states, also for tax-inclusive prices.
  const unadjusted = await price(lineItems.map(item => ({ ...item, adjustmentPercent: null })));
  let untaxed = false;
  const lines = lineItems.map((item, index) => {
    const rate = item.taxRateId ? rateById.get(item.taxRateId) : undefined;
    const { category, percent, reason } = categoryOf(rate, client, vatStatus);
    if (!rate && vatStatus === VatStatus.REGISTERED) {
      untaxed = true;
    }
    return {
      name: item.description,
      quantity: Number(item.quantity),
      unitCode: item.unitCode || 'C62',
      net: fromMinor(priced[index].netMinor),
      tax: fromMinor(priced[index].taxMinor),
      adjustment: Number(item.adjustmentPercent ?? 0)
        ? {
            percent: Number(item.adjustmentPercent),
            amount: fromMinor(priced[index].netMinor - unadjusted[index].netMinor),
          }
        : null,
      category,
      rate: percent,
      exemptionReason: reason,
    };
  });
  return { lines, untaxed };
}

/**
 * A credit note's lines in runs by the invoice they came off, which each line's
 * description names first (`INV-7: …`, as the credit note writes it).
 */
export function creditedRuns(
  lineItems: Array<{ description: string }>,
  invoices: Array<{ id: string; invoiceNumber: string | null }>,
): number[] {
  const prefixes = invoices.map(invoice => `${invoice.invoiceNumber ?? invoice.id}: `);
  const runs: number[] = [];
  let last: number | null = null;
  for (const item of lineItems) {
    const owner = prefixes.findIndex(prefix => item.description.startsWith(prefix));
    if (runs.length > 0 && owner === last) {
      runs[runs.length - 1] += 1;
    } else {
      runs.push(1);
      last = owner;
    }
  }
  return runs;
}
