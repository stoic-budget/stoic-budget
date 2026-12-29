import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { roundToScale } from '../../common/utils/money.util';
import { pricingDecimalsOf } from '../../contracts/money/pricing';
import type { Invoice } from '../../entities/invoice.entity';
import { InvoiceLineItem } from '../../entities/invoice-line-item.entity';

/**
 * A document priced in whole units (a new yen invoice) cannot state half a yen: a line whose
 * quantity × unit price is not a whole amount (3 × 333.33) would be rounded behind the typed
 * figures. It is refused with the line named, so the figures typed are the figures issued.
 */
export function assertWholeUnitLines(
  currency: string,
  pricingVersion: number,
  items: ReadonlyArray<{ quantity: number | string; unitPrice: number | string }>,
): void {
  assertUnitPricesStorable(items);
  if (pricingDecimalsOf(currency, pricingVersion) !== 0) {
    return;
  }
  items.forEach((item, index) => {
    const base = Number((Number(item.quantity) * Number(item.unitPrice)).toPrecision(12));
    if (Math.abs(base - Math.round(base)) > 1e-9) {
      throw new BadRequestException(
        appError('INVOICE_FRACTIONAL_UNITS', {
          line: index + 1,
          currency: currency.toUpperCase(),
        }),
      );
    }
  });
}

/**
 * The lines a draft will hold, in the currency it will be in: an edit of the lines or of the
 * currency checks the new lines, or the ones it already has.
 */
export async function assertDraftWholeUnits(
  manager: EntityManager,
  invoice: Invoice,
  dto: {
    lineItems?: Array<{ quantity: number; unitPrice: number }> | null;
    currency?: string | null;
  },
): Promise<void> {
  if (!dto.lineItems && dto.currency == null) {
    return;
  }
  const items =
    dto.lineItems ??
    (await manager.getRepository(InvoiceLineItem).findBy({ invoiceId: invoice.id }));
  assertWholeUnitLines(invoice.currency, invoice.pricingVersion, items);
}

/**
 * An invoice line's unit price and quantity are stored in hundredths, whatever the currency (KWD or
 * USD): a finer price (1.234, 1.2345) or quantity (0.333 hours) would be cut behind the typed
 * figure, and the line would be issued for another amount, so it is refused, as the other surfaces
 * refuse an amount finer than they can hold. The refusal names the first such line and its figure,
 * in the order the form shows them (#2079).
 */
function assertUnitPricesStorable(
  items: ReadonlyArray<{ quantity: number | string; unitPrice: number | string }>,
): void {
  const tooFine = (value: number | string) => roundToScale(Number(value)) !== Number(value);
  items.forEach((item, index) => {
    if (tooFine(item.quantity)) {
      throw new BadRequestException(
        appError('INVOICE_LINE_QUANTITY_DECIMALS', { line: index + 1 }),
      );
    }
    if (tooFine(item.unitPrice)) {
      throw new BadRequestException(
        appError('INVOICE_LINE_UNIT_PRICE_DECIMALS', { line: index + 1 }),
      );
    }
  });
}
