import { IsNull, type Repository } from 'typeorm';
import type { DashboardDataHealth } from '../../contracts';
import type { Statement } from '../../entities/statement.entity';
import type { Transaction } from '../../entities/transaction.entity';

/**
 * What the workspace holds at all, whatever the dashboard's window: its newest
 * statement upload, and whether it has a row from any source (a statement, the
 * bank feed, a row typed in by hand, an approved receipt, an invoice payment),
 * counted or still waiting in Review. Only a workspace with neither gets the
 * "upload your first statement" empty state (#1754): one that only sends
 * invoices or types its rows in never uploads, yet has figures to show.
 *
 * A row on a statement in the trash is not there: the trash takes its rows out
 * of every figure, the same rule as `countedWhere`.
 */
export async function dataPresence(
  statements: Repository<Statement>,
  transactions: Repository<Transaction>,
  workspaceId: string,
): Promise<Pick<DashboardDataHealth, 'lastUploadDate' | 'hasRows'>> {
  const [latestStatement, hasRows] = await Promise.all([
    statements.findOne({
      where: { workspaceId, deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
      select: { createdAt: true },
    }),
    transactions.exists({
      where: [
        { workspaceId, statementId: IsNull() },
        { workspaceId, statement: { deletedAt: IsNull() } },
      ],
    }),
  ]);
  return { lastUploadDate: latestStatement?.createdAt?.toISOString() ?? null, hasRows };
}
