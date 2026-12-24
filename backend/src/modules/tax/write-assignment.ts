import { In, IsNull, Not, Or, type Repository } from 'typeorm';
import { TaxSource, type Transaction } from '../../entities/transaction.entity';

/** The figures `resolve` works out, as the row stores them. */
type Figures = Pick<
  Transaction,
  | 'taxRateId'
  | 'taxRuleId'
  | 'taxSource'
  | 'taxAmount'
  | 'taxNetAmount'
  | 'taxReverseCharge'
  | 'taxNotionalAmount'
>;

/**
 * Stores reassessed figures on a row, only while it is not filed and still has
 * what they were worked out from: an edit made meanwhile (a new category, a new
 * payee) keeps the figures its own save set, instead of an older read's.
 * Figures read off a document (`PARSED`: the invoice a payment settles) are the
 * document's, not the engine's, and are never written over. Nor is a rate
 * picked by hand meanwhile: only a row read with that same rate gets its
 * figures. Returns how many rows changed: 0 or 1.
 */
export async function writeAssignment(
  transactions: Repository<Transaction>,
  row: Transaction,
  figures: Figures,
): Promise<number> {
  const result = await transactions.update(
    {
      id: row.id,
      workspaceId: row.workspaceId,
      taxLocked: false,
      categoryId: row.categoryId ?? IsNull(),
      payeeId: row.payeeId ?? IsNull(),
      transactionType: row.transactionType,
      ...(row.taxSource === TaxSource.MANUAL
        ? { taxSource: TaxSource.MANUAL, taxRateId: row.taxRateId ?? IsNull() }
        : { taxSource: Or(IsNull(), Not(In([TaxSource.PARSED, TaxSource.MANUAL]))) }),
    },
    {
      taxRateId: figures.taxRateId,
      taxRuleId: figures.taxRuleId,
      taxSource: figures.taxSource,
      taxAmount: figures.taxAmount,
      taxNetAmount: figures.taxNetAmount,
      taxReverseCharge: figures.taxReverseCharge,
      taxNotionalAmount: figures.taxNotionalAmount,
    },
  );
  return result.affected ?? 0;
}
