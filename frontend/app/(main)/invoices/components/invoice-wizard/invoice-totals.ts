import { fromMinor, toMinor } from '@/app/lib/contracts/money/minor';
import { lineAmount as coreLineAmount, priceLineAmounts } from '@/app/lib/contracts/money/pricing';
import type { InvoiceLineItemInput } from '@/app/lib/invoices-api';

export interface TaxRateOption {
  id: string;
  name: string;
  rate: number;
  /** A reverse-charge rate: the buyer accounts for the tax, the invoice charges none. */
  isReverseCharge?: boolean;
}

/** Quantity × unit price after the line's discount or surcharge, as the backend prices it. */
export function lineAmount(item: InvoiceLineItemInput, decimals: 0 | 2 = 2): number {
  return coreLineAmount(item, decimals);
}

/**
 * The same split the backend does — it is the same function (the money core's
 * `priceLineAmounts`), so the form and the saved invoice agree: a tax-inclusive
 * price has its tax extracted, an exclusive one has it added.
 */
export function computeTotals(
  lineItems: InvoiceLineItemInput[],
  taxRates: TaxRateOption[],
  pricesIncludeTax: boolean,
  version = 2,
  decimals: 0 | 2 = 2,
) {
  const rateById = new Map(taxRates.map(rate => [rate.id, rate]));
  let priced: ReturnType<typeof priceLineAmounts>;
  try {
    priced = priceLineAmounts(
      lineItems.map(item => {
        const rate = item.taxRateId ? rateById.get(item.taxRateId) : undefined;
        return {
          amountMinor: toMinor(coreLineAmount(item, decimals)),
          rate: rate?.rate ?? 0,
          isInclusive: Boolean(rate) && pricesIncludeTax,
          isReverseCharge: rate?.isReverseCharge ?? false,
        };
      }),
      version,
      decimals,
    );
  } catch {
    // A figure the core refuses (not a number, out of range) is no total yet, not a crashed form.
    return { subtotal: Number.NaN, taxTotal: Number.NaN, total: Number.NaN };
  }
  const net = priced.reduce((sum, line) => sum + line.netMinor, 0);
  const tax = priced.reduce((sum, line) => sum + line.taxMinor, 0);
  return { subtotal: fromMinor(net), taxTotal: fromMinor(tax), total: fromMinor(net + tax) };
}
