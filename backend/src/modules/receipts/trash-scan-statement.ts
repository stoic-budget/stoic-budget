import type { Repository } from 'typeorm';
import { assertRepaymentsUnlocked, assertRowsRemovable } from '../../common/utils/tax-lock.util';
import type { Statement } from '../../entities/statement.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { writeTrashState } from '../statements/helpers/trash-state';
import { setAsideStatementRows } from '../transactions/helpers/take-back-rows';

/**
 * Trashes the statement a scan's receipt booked, with the receipt. That takes
 * its row out of the counts, so it is refused once a filed return holds the
 * row, as trashing a statement is. Answers whether it was trashed now.
 */
export async function trashScanStatement(
  statements: Repository<Statement>,
  transactions: Repository<Transaction>,
  statementId: string,
  workspaceId: string,
): Promise<boolean> {
  const statement = await statements.findOne({ where: { id: statementId, workspaceId } });
  if (!statement || statement.deletedAt) return false;
  const rows = { statementId: statement.id, workspaceId };
  await assertRowsRemovable(transactions, rows);
  await assertRepaymentsUnlocked(transactions, rows);
  statement.deletedAt = new Date();
  // Its copies elsewhere (a bank row flagged against the scan) count meanwhile.
  await statements.manager.transaction(async manager => {
    await setAsideStatementRows(manager, workspaceId, [statement.id]);
    await writeTrashState(manager, statement);
  });
  return true;
}
