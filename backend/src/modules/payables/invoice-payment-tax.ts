import type { EntityManager } from 'typeorm';
import { fromMinor, roundHalfAwayFromZero, toMinor } from '../../common/utils/money.util';
import { Invoice } from '../../entities/invoice.entity';
import { InvoiceLineItem } from '../../entities/invoice-line-item.entity';
import { Payable, PayableDirection, PayableSource } from '../../entities/payable.entity';
import { PayablePayment } from '../../entities/payable-payment.entity';
import { TaxRate } from '../../entities/tax-rate.entity';
import { TaxSource, Transaction } from '../../entities/transaction.entity';
import { priceLines } from '../invoices/invoice-pricing';

const NO_FIGURES = {
  taxRateId: null,
  taxRuleId: null,
  taxSource: null,
  taxAmount: null,
  taxNetAmount: null,
  taxReverseCharge: false,
  taxNotionalAmount: null,
};

/**
 * Puts the VAT the invoice charged on the row that pays it, so the return, the
 * UStVA and the reserve sum the invoice's tax, not the default rate's (#1127).
 *
 * - The payment's share: tax = invoice tax × payment ÷ invoice total, rounded
 *   once; the rest of the payment is the net. A full payment gets the invoice's
 *   exact figures. The payment is what the client paid, fee included: the
 *   processor's fee is its own charge and does not lower the VAT of the sale.
 * - Reverse charge: no tax, and no notional tax either. The seller owes none;
 *   the buyer accounts for it, so nothing of this sale belongs on either side
 *   of the seller's return.
 * - Stored as `PARSED`, which `reassess` and the row's edits leave alone.
 *
 * Left to the engine, as before: a row that pays more than one bill (one set of
 * figures for several invoices), an invoice whose lines are at more than one
 * rate (a row holds one rate), lines with no rate at all, a row in another
 * currency, and a row on a filed return.
 */
export async function writeInvoiceTax(
  manager: EntityManager,
  workspaceId: string,
  transactionId: string,
): Promise<void> {
  const payments = await manager
    .getRepository(PayablePayment)
    .find({ where: { transactionId, workspaceId } });
  if (payments.length !== 1) return;
  const [payment] = payments;
  const payable = await manager
    .getRepository(Payable)
    .findOne({ where: { id: payment.payableId, workspaceId } });
  if (payable?.source !== PayableSource.INVOICE) return;
  if (payable.direction !== PayableDirection.RECEIVABLE) return;
  const invoice = await manager
    .getRepository(Invoice)
    .findOne({ where: { payableId: payable.id, workspaceId } });
  if (!invoice) return;
  const lines = await manager
    .getRepository(InvoiceLineItem)
    .find({ where: { invoiceId: invoice.id }, order: { sortOrder: 'ASC' } });
  const rateIds = new Set(lines.map(line => line.taxRateId));
  const [taxRateId] = rateIds;
  if (rateIds.size !== 1 || !taxRateId) return;
  const rate = await manager
    .getRepository(TaxRate)
    .findOne({ where: { id: taxRateId, workspaceId } });
  const rows = manager.getRepository(Transaction);
  const row = await rows.findOne({ where: { id: transactionId, workspaceId } });
  if (!(rate && row) || row.currency.toUpperCase() !== invoice.currency.toUpperCase()) return;

  const priced = await priceLines(manager, lines, invoice.pricesIncludeTax);
  const grossMinor = priced.reduce((sum, line) => sum + line.grossMinor, 0);
  const invoiceTaxMinor = priced.reduce((sum, line) => sum + line.taxMinor, 0);
  if (grossMinor <= 0) return;
  const paidMinor = toMinor(Number(payment.amount));
  const taxMinor = roundHalfAwayFromZero((invoiceTaxMinor * paidMinor) / grossMinor);
  await rows.update(
    { id: row.id, workspaceId, taxLocked: false },
    {
      taxRateId: rate.id,
      taxRuleId: null,
      taxSource: TaxSource.PARSED,
      taxAmount: fromMinor(taxMinor),
      taxNetAmount: fromMinor(paidMinor - taxMinor),
      taxReverseCharge: rate.isReverseCharge,
      taxNotionalAmount: fromMinor(taxMinor),
    },
  );
}

/**
 * A payment left the row: the invoice's figures go with it. Written again when
 * the row still pays exactly one invoice; otherwise cleared, and the caller
 * reassesses the row once its transaction commits. Returns whether it must.
 */
export async function releaseInvoiceTax(
  manager: EntityManager,
  workspaceId: string,
  transactionId: string,
): Promise<boolean> {
  const cleared = await manager
    .getRepository(Transaction)
    .update(
      { id: transactionId, workspaceId, taxLocked: false, taxSource: TaxSource.PARSED },
      NO_FIGURES,
    );
  if (!cleared.affected) return false;
  await writeInvoiceTax(manager, workspaceId, transactionId);
  return true;
}
