import type { EntityManager } from 'typeorm';
import { fromMinor, roundHalfAwayFromZero, toMinor } from '../../common/utils/money.util';
import { Invoice } from '../../entities/invoice.entity';
import { InvoiceLineItem } from '../../entities/invoice-line-item.entity';
import { Payable, PayableDirection, PayableSource } from '../../entities/payable.entity';
import { PayablePayment } from '../../entities/payable-payment.entity';
import { TaxRate } from '../../entities/tax-rate.entity';
import { TaxSource, Transaction, TransactionType } from '../../entities/transaction.entity';
import { assessAfterCommit } from '../tax/assess-after-commit';

/** The tax figures a row stores, as `resolve` returns them. */
export type InvoiceFigures = Pick<
  Transaction,
  | 'taxRateId'
  | 'taxRuleId'
  | 'taxSource'
  | 'taxAmount'
  | 'taxNetAmount'
  | 'taxReverseCharge'
  | 'taxNotionalAmount'
>;

const NO_FIGURES: InvoiceFigures = {
  taxRateId: null,
  taxRuleId: null,
  taxSource: null,
  taxAmount: null,
  taxNetAmount: null,
  taxReverseCharge: false,
  taxNotionalAmount: null,
};

type RowFacts = Pick<
  Transaction,
  'id' | 'workspaceId' | 'amount' | 'credit' | 'currency' | 'transactionType'
>;

/**
 * The VAT the invoice charged, for the row that pays it (#1127), or null when
 * the row is not simply that invoice's payment and the engine assesses it.
 *
 * - Only a row that pays exactly one bill, an invoice's receivable, and whose
 *   amount is that payment (or the payment less the processor fee recorded
 *   with it). A row paying several bills, or carrying more money than the
 *   payment, holds figures for more than this invoice.
 * - Only an invoice whose lines are all at one rate: a row holds one rate.
 * - The tax is the invoice's stored tax total, never the lines priced again at
 *   today's rate. Each payment takes its share in payment-date order: the tax
 *   the payments up to and including it cover, less the tax of the ones
 *   before, each rounded once. The payment that completes the invoice so
 *   takes the remainder, and the payments add up to the invoice's tax.
 * - The share is of what the client paid, fee included: the processor's fee is
 *   its own charge and does not lower the VAT of the sale.
 * - Reverse charge: no tax and no notional tax. The seller owes none; the
 *   buyer accounts for it.
 */
export async function invoiceFiguresOf(
  manager: EntityManager,
  row: RowFacts,
): Promise<InvoiceFigures | null> {
  const { workspaceId } = row;
  if (row.transactionType !== TransactionType.INCOME) return null;
  const payments = manager.getRepository(PayablePayment);
  const onRow = await payments.find({ where: { transactionId: row.id, workspaceId } });
  if (onRow.length !== 1) return null;
  const [payment] = onRow;
  const rowMinor = toMinor(Math.abs(Number(row.amount ?? row.credit ?? 0)));
  const paidMinor = toMinor(Number(payment.amount));
  const feeMinor = toMinor(Number(payment.feeAmount ?? 0));
  if (rowMinor !== paidMinor && rowMinor !== paidMinor - feeMinor) return null;

  const payable = await manager
    .getRepository(Payable)
    .findOne({ where: { id: payment.payableId, workspaceId } });
  if (payable?.source !== PayableSource.INVOICE) return null;
  if (payable.direction !== PayableDirection.RECEIVABLE) return null;
  const invoice = await manager
    .getRepository(Invoice)
    .findOne({ where: { payableId: payable.id, workspaceId } });
  if (!invoice || invoice.currency.toUpperCase() !== row.currency.toUpperCase()) return null;
  const lines = await manager
    .getRepository(InvoiceLineItem)
    .find({ where: { invoiceId: invoice.id }, select: { id: true, taxRateId: true } });
  const rateIds = new Set(lines.map(line => line.taxRateId));
  const [taxRateId] = rateIds;
  if (rateIds.size !== 1 || !taxRateId) return null;
  const rate = await manager
    .getRepository(TaxRate)
    .findOne({ where: { id: taxRateId, workspaceId } });
  const totalMinor = toMinor(Number(invoice.total));
  if (!rate || totalMinor <= 0) return null;

  const all = await payments.find({
    where: { payableId: payable.id, workspaceId },
    order: { paidOn: 'ASC', createdAt: 'ASC', id: 'ASC' },
  });
  const beforeMinor = all
    .slice(
      0,
      all.findIndex(other => other.id === payment.id),
    )
    .reduce((sum, other) => sum + toMinor(Number(other.amount)), 0);
  const invoiceTaxMinor = toMinor(Number(invoice.taxTotal));
  const coveredBy = (paid: number) =>
    roundHalfAwayFromZero((invoiceTaxMinor * Math.min(paid, totalMinor)) / totalMinor);
  const taxMinor = coveredBy(beforeMinor + paidMinor) - coveredBy(beforeMinor);
  return {
    taxRateId: rate.id,
    taxRuleId: null,
    taxSource: TaxSource.PARSED,
    taxAmount: fromMinor(taxMinor),
    taxNetAmount: fromMinor(paidMinor - taxMinor),
    taxReverseCharge: rate.isReverseCharge,
    taxNotionalAmount: fromMinor(taxMinor),
  };
}

/**
 * Brings rows in line with the payments on them: the invoice's figures where
 * `invoiceFiguresOf` gives some, otherwise the engine's. A row that had the
 * invoice's figures and no longer qualifies is cleared, then assessed once
 * the transaction commits. A rate picked by hand and a filed row are never
 * touched. Each row is locked first, so two payments landing on one row at
 * once are seen together by whichever comes second. `NO KEY UPDATE`, not
 * `UPDATE`: each payment's insert already holds `KEY SHARE` on the row through
 * its foreign key, and two of those asking for `UPDATE` deadlock.
 */
export async function syncInvoiceRows(
  manager: EntityManager,
  workspaceId: string,
  ids: string[],
): Promise<void> {
  const rows = manager.getRepository(Transaction);
  for (const id of [...new Set(ids)].sort()) {
    await manager.query(
      'SELECT id FROM transactions WHERE id = $1 AND workspace_id = $2 FOR NO KEY UPDATE',
      [id, workspaceId],
    );
    const row = await rows.findOne({ where: { id, workspaceId } });
    if (!row || row.taxLocked || row.taxSource === TaxSource.MANUAL) continue;
    const figures = await invoiceFiguresOf(manager, row);
    if (figures || row.taxSource === TaxSource.PARSED) {
      await rows.update({ id, workspaceId, taxLocked: false }, figures ?? NO_FIGURES);
    }
    if (!figures && row.taxSource === TaxSource.PARSED) {
      assessAfterCommit(manager, workspaceId, [id]);
    }
  }
}

/**
 * After a payment of a bill changed (recorded, linked, booked, taken off):
 * every row the bill's payments stand on, since each one's share depends on
 * the others, and the rows a payment just left.
 */
export async function syncInvoiceTax(
  manager: EntityManager,
  workspaceId: string,
  payableId: string,
  rowIds: Array<string | null | undefined>,
): Promise<void> {
  const payments = await manager
    .getRepository(PayablePayment)
    .find({ where: { payableId, workspaceId }, select: { id: true, transactionId: true } });
  const ids = [...payments.map(payment => payment.transactionId), ...rowIds].filter(
    (id): id is string => Boolean(id),
  );
  if (ids.length > 0) await syncInvoiceRows(manager, workspaceId, ids);
}
