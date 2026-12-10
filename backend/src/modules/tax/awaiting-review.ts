import { Between, In, IsNull, Not, Or, Raw, type Repository } from 'typeorm';
import { countedWhere } from '../../common/utils/counted-transactions.util';
import { TaxSource, type Transaction, TransactionType } from '../../entities/transaction.entity';
import { VatStatus } from '../../entities/workspace.entity';
import { NON_TAXABLE_NATURES } from './tax-assignment.service';

/**
 * Rows of the period with tax that still wait in Review: unconfirmed, they are
 * not in the return. Filing without them leaves their VAT out, so the return
 * page says how many there are. Zero-tax rows are left out (approving them
 * changes nothing), as are pending bank holds, transfers, rows on a trashed
 * statement and suspected duplicates (a duplicate Review keeps stays out).
 */
export function countAwaitingReview(
  transactions: Repository<Transaction>,
  workspaceId: string,
  periodStart: string,
  periodEnd: string,
): Promise<number> {
  return transactions.count({
    where: [{ statementId: IsNull() }, { statement: { deletedAt: IsNull() } }].map(onStatement => ({
      ...onStatement,
      workspaceId,
      isVerified: false,
      isDuplicate: false,
      isPending: false,
      transferPairId: IsNull(),
      // Only rows whose approval changes the return: tax, or reverse charge.
      taxAmount: Raw(column => {
        // Raw hands over `Alias.taxAmount`, unquoted and by property name.
        const alias = `"${column.split('.')[0].replace(/"/g, '')}"`;
        return `(${alias}."tax_amount" <> 0 OR ${alias}."tax_reverse_charge" = true)`;
      }),
      transactionDate: Between(new Date(periodStart), new Date(periodEnd)),
    })),
  });
}

/**
 * Counted rows of the period that a category would bring into the return:
 * no category and so no tax worked out, while the workspace is registered for
 * VAT (#669). Rows that keep a hand-picked rate are in the return already;
 * transfers, salary, loans and tax payments are never taxable; zero rows
 * change nothing. The counted rows are the return's own (`countedWhere`).
 */
export function countUncategorized(
  transactions: Repository<Transaction>,
  workspaceId: string,
  periodStart: string,
  periodEnd: string,
): Promise<number> {
  return transactions.count({
    where: countedWhere({
      workspaceId,
      workspace: { vatStatus: VatStatus.REGISTERED },
      transferPairId: IsNull(),
      categoryId: IsNull(),
      taxAmount: IsNull(),
      amount: Not(0),
      transactionNature: Or(IsNull(), Not(In([...NON_TAXABLE_NATURES]))),
      transactionDate: Between(new Date(periodStart), new Date(periodEnd)),
    }),
  });
}

/**
 * Counted income rows of the period that pay invoices in another currency and
 * still carry the engine's VAT, or none, not the invoices' (#1127): the invoices' VAT
 * needs the day's rate, looked up after the payment commits, and none was
 * stored yet (or that pass did not run). Read from the data itself, so a
 * crash cannot hide one. A row that also pays a bill with no invoice is the
 * engine's by design and is not counted; neither is a rate picked by hand.
 */
export function countInvoiceVatPending(
  transactions: Repository<Transaction>,
  workspaceId: string,
  periodStart: string,
  periodEnd: string,
  /** Waiting rows whose figures this read works out (`ratedInvoiceRows`). */
  settled: readonly string[] = [],
): Promise<number> {
  return transactions.count({
    where: countedWhere({
      workspaceId,
      transferPairId: IsNull(),
      transactionType: TransactionType.INCOME,
      transactionDate: Between(new Date(periodStart), new Date(periodEnd)),
      id: Raw(
        column => {
          // Raw hands over `Alias.id`, unquoted and by property name.
          const alias = `"${column.split('.')[0].replace(/"/g, '')}"`;
          const paid = (bill: string) =>
            `SELECT 1 FROM payable_payments pp JOIN payables p ON p.id = pp.payable_id
             AND p.workspace_id = pp.workspace_id AND p.deleted_at IS NULL
           WHERE pp.transaction_id = ${alias}."id" AND (${bill})`;
          const invoice = `p.source = 'invoice' AND p.direction = 'receivable'`;
          // Not yet the invoices' figures: the engine's, or none for want of a rate.
          const unsettled = `${alias}."tax_source" IS NULL
          OR ${alias}."tax_source" NOT IN ('${TaxSource.PARSED}', '${TaxSource.MANUAL}')
          OR (${alias}."tax_source" = '${TaxSource.PARSED}' AND ${alias}."tax_amount" IS NULL)`;
          const left = settled.length > 0 ? ` AND ${alias}."id" NOT IN (:...settled)` : '';
          return `(${unsettled})${left} AND (EXISTS (${paid(`${invoice} AND upper(p.currency) <> upper(${alias}."currency")`)})
          AND NOT EXISTS (${paid(`NOT (${invoice})`)}))`;
        },
        settled.length > 0 ? { settled: [...settled] } : {},
      ),
    }),
  });
}

/** What the return of a period leaves out, for its warnings. */
export interface ReturnGaps {
  /** Rows of the period with tax still waiting in Review: not in the return. */
  awaitingReview: number;
  /** Counted rows of the period with no category, so no tax (#669). */
  uncategorized: number;
  /** Rows paying invoices in another currency still on the engine's VAT (#1127). */
  invoiceVatPending: number;
}

/** The figures of those, for a period. */
export async function returnGaps(
  transactions: Repository<Transaction>,
  workspaceId: string,
  periodStart: string,
  periodEnd: string,
  settled: readonly string[] = [],
): Promise<ReturnGaps> {
  const [awaitingReview, uncategorized, invoiceVatPending] = await Promise.all([
    countAwaitingReview(transactions, workspaceId, periodStart, periodEnd),
    countUncategorized(transactions, workspaceId, periodStart, periodEnd),
    countInvoiceVatPending(transactions, workspaceId, periodStart, periodEnd, settled),
  ]);
  return { awaitingReview, uncategorized, invoiceVatPending };
}
