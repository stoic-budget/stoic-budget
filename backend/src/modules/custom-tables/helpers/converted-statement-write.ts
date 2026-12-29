import type { EntityManager } from 'typeorm';
import { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import type { AuditWriter } from '../../transactions/services/reimbursement-category';
import { flagRepeatedRows } from './converted-repeats';
import { removeConvertedRows } from './converted-rows-removal';

/**
 * Writes a converted table: the rows it replaces go, the statement is saved and
 * the new rows are inserted in one transaction. A refusal (a repayment on a filed
 * return) or a failed write leaves the statement and its old rows as they were.
 */
export function writeConvertedStatement(
  manager: EntityManager,
  audit: AuditWriter,
  input: {
    workspaceId: string;
    userId: string;
    /** The statement of an earlier conversion, whose rows are replaced. */
    replacedStatementId: string | undefined;
    statement: Statement;
    /** `drafts[i]` is the transaction of `rows[i]`. */
    drafts: Transaction[];
    rows: ReadonlyArray<{ rowNumber: number }>;
  },
): Promise<{ savedStatement: Statement; savedTransactions: Transaction[]; warnings: string[] }> {
  const { workspaceId, userId, replacedStatementId, statement, drafts, rows } = input;
  return manager.transaction(async tx => {
    const pointCopiesAt = replacedStatementId
      ? await removeConvertedRows(tx, audit, workspaceId, replacedStatementId, userId)
      : null;
    const savedStatement = await tx.getRepository(Statement).save(statement);
    const transactions = tx.getRepository(Transaction);
    for (const draft of drafts) {
      draft.statementId = savedStatement.id;
    }
    // Identical rows import as identical statement lines do: kept, the repeat flagged.
    const warnings = await flagRepeatedRows(transactions, workspaceId, drafts, rows);
    const savedTransactions = await transactions.save(drafts);
    await pointCopiesAt?.(savedTransactions);
    return { savedStatement, savedTransactions, warnings };
  });
}
