import type { EntityManager } from 'typeorm';
import { fromMinor, toMinor } from '../../common/utils/money.util';
import { TaxSource, type Transaction } from '../../entities/transaction.entity';
import { type InvoicePart, invoicePartsOf } from '../payables/invoice-payment-parts';
import { vatFiguresOf, vatSideOfRow } from './vat-figures';

/** What one part of a row puts on a return (see `vatFiguresOf`), with its rate. */
export type VatPart = ReturnType<typeof vatFiguresOf> & {
  /** NULL: no rate, as on an invoice's lines that charged no VAT. */
  ratePercent: number | null;
};

/**
 * What each row puts on a VAT return, part by part, in the rows' order. A row
 * stores one rate; a row paying invoices whose lines are at several rates, or
 * at none, stores their sum without a rate, and comes apart here into one
 * part per rate of those invoices (#1127), so the return and the UStVA box
 * each rate on its own. Every other row is one part, read before the caller
 * redacts it (`vatFiguresOf` reads the category a private row had).
 *
 * The split is read from the invoices and payments as they are now, so it is
 * taken only while it still adds up to what the row stores. A filed row keeps
 * its figures while its payments may change; one whose split no longer adds
 * up stays one part, with no rate, and the UStVA lists it as an open item.
 */
export async function vatRowsOf<T extends Transaction>(
  manager: EntityManager,
  rows: T[],
): Promise<Array<{ transaction: T; figures: VatPart }>> {
  const result: Array<{ transaction: T; figures: VatPart }> = [];
  for (const transaction of rows) {
    const live =
      transaction.taxSource === TaxSource.PARSED && !transaction.taxRateId
        ? await invoicePartsOf(manager, transaction)
        : null;
    const parts = Array.isArray(live) && addsUp(live, transaction) ? live : null;
    if (!parts) {
      const ratePercent = transaction.taxRate ? Number(transaction.taxRate.rate) : null;
      result.push({ transaction, figures: { ...vatFiguresOf(transaction), ratePercent } });
      continue;
    }
    const { sale, sign } = vatSideOfRow(transaction);
    for (const part of parts) {
      const tax = part.reverseCharge ? part.notionalMinor : part.taxMinor;
      result.push({
        transaction,
        figures: {
          reverseCharge: part.reverseCharge,
          sale,
          tax: sign * fromMinor(tax),
          net: sign * fromMinor(part.netMinor),
          ratePercent: part.ratePercent,
        },
      });
    }
  }
  return result;
}

/** Whether the parts add up to the figures the row stores. */
function addsUp(parts: InvoicePart[], row: Transaction): boolean {
  const sum = (field: 'taxMinor' | 'netMinor' | 'notionalMinor') =>
    parts.reduce((total, part) => total + part[field], 0);
  return (
    sum('taxMinor') === toMinor(Number(row.taxAmount ?? 0)) &&
    sum('netMinor') === toMinor(Number(row.taxNetAmount ?? 0)) &&
    sum('notionalMinor') === toMinor(Number(row.taxNotionalAmount ?? 0))
  );
}
