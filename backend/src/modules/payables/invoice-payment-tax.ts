import { type EntityManager, IsNull, Not, Or } from 'typeorm';
import { fromMinor } from '../../common/utils/money.util';
import { PayablePayment } from '../../entities/payable-payment.entity';
import { TaxSource, Transaction } from '../../entities/transaction.entity';
import { assessAfterCommit } from '../tax/assess-after-commit';
import { AFTER_COMMIT, invoicePartsOf, type RowFacts } from './invoice-payment-parts';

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

/**
 * The VAT the invoices charged, for the row that pays them (#1127), or null
 * when the row is not only invoices' money and the engine assesses it. The
 * sum of the row's parts (`invoicePartsOf`): a row stores one rate, so one
 * paying lines at several rates stores no rate, and the VAT return and the
 * UStVA take it apart again by rate (`tax/vat-parts`). Reverse charge only
 * when every part is. With no rate for the day the row is left unassessed:
 * the invoice's, with no figures, until a rate is entered (`InvoiceRateListener`).
 */
export async function invoiceFiguresOf(
  manager: EntityManager,
  row: RowFacts,
): Promise<InvoiceFigures | null | typeof AFTER_COMMIT> {
  const parts = await invoicePartsOf(manager, row);
  if (!parts || parts === AFTER_COMMIT) return parts;
  if ('noRate' in parts) return { ...NO_FIGURES, taxSource: TaxSource.PARSED };
  const sum = (field: 'taxMinor' | 'notionalMinor' | 'netMinor') =>
    fromMinor(parts.reduce((total, part) => total + part[field], 0));
  return {
    taxRateId: parts.length === 1 ? parts[0].taxRateId : null,
    taxRuleId: null,
    taxSource: TaxSource.PARSED,
    taxAmount: sum('taxMinor'),
    taxNetAmount: sum('netMinor'),
    taxReverseCharge: parts.every(part => part.reverseCharge),
    taxNotionalAmount: sum('notionalMinor'),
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
    const found = await invoiceFiguresOf(manager, row);
    if (found === AFTER_COMMIT) {
      // Asked again once the transaction commits, with the day's rate. Until
      // then the row is not left with invoice figures that may no longer
      // hold: cleared, and the engine's meanwhile, so a pass that fails
      // leaves a row the return names (`countInvoiceVatPending`).
      if (row.taxSource === TaxSource.PARSED) {
        await rows.update(
          { id, workspaceId, taxLocked: false, taxSource: TaxSource.PARSED },
          NO_FIGURES,
        );
        assessAfterCommit(manager, workspaceId, [id]);
      }
      assessAfterCommit(manager, workspaceId, [id], true);
      continue;
    }
    const figures = found;
    if (figures || row.taxSource === TaxSource.PARSED) {
      // Never over a rate picked by hand meanwhile: after a commit this runs
      // without the row's lock, while the day's rate is looked up.
      await rows.update(
        { id, workspaceId, taxLocked: false, taxSource: Or(IsNull(), Not(TaxSource.MANUAL)) },
        figures ?? NO_FIGURES,
      );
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
