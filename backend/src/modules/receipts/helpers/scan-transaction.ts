import type { EntityManager, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { Receipt } from '../../../entities/receipt.entity';
import { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { NOT_READ_NOTE } from '../../parsing/helpers/scan-reading-notes.helper';

/**
 * The transaction a scan upload booked for this receipt. Only a scan's own
 * statement qualifies: a bank statement uploaded through the scan holds
 * unrelated rows.
 */
export async function findScanTransaction(
  manager: EntityManager,
  receipt: Receipt,
  workspaceId: string,
): Promise<Transaction | null> {
  if (!receipt.statementId) {
    return null;
  }
  const statement = await manager.getRepository(Statement).findOne({
    where: { id: receipt.statementId, workspaceId },
    select: {
      id: true,
      parsingDetails: true,
    },
  });
  if (statement?.parsingDetails?.detectedBy !== 'receipt-scan') {
    return null;
  }
  return manager
    .getRepository(Transaction)
    .findOne({ where: { statementId: statement.id, workspaceId } });
}

/**
 * Saves the receipt. Once it no longer says it could not be read, its scan's document stops saying
 * so too: the statement page and the "warnings" filter read their own copy of the note.
 */
export async function saveReceipt(
  receipts: Repository<Receipt>,
  receipt: Receipt,
): Promise<Receipt> {
  const saved = await receipts.save(receipt);
  const { amount, date, validationIssues } = saved.parsedData ?? {};
  if (!(saved.statementId && amount && date) || validationIssues?.includes(NOT_READ_NOTE)) {
    return saved;
  }
  const statements = receipts.manager.getRepository(Statement);
  const where = { id: saved.statementId, workspaceId: saved.workspaceId };
  const statement = await statements.findOne({
    where,
    select: { id: true, parsingDetails: true },
  });
  const details = statement?.parsingDetails;
  if (details?.detectedBy === 'receipt-scan' && details.warnings?.includes(NOT_READ_NOTE)) {
    const read = (warning: string) => warning !== NOT_READ_NOTE;
    const { validation } = details;
    await statements.update(where, {
      parsingDetails: {
        ...details,
        warnings: details.warnings.filter(read),
        ...(validation && {
          validation: { ...validation, warnings: validation.warnings.filter(read) },
        }),
      },
    } as QueryDeepPartialEntity<Statement>);
  }
  return saved;
}
