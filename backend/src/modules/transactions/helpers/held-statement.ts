import { ConflictException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { Statement, StatementStatus } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';

/**
 * A statement held for a check (`needs_review`: its balance does not add up, or
 * it may have been misread) promises on its page that its rows stay out until
 * someone presses "Confirm discrepancy" there (#1770). Rows still waiting in
 * Review stay out because nothing counts unconfirmed; so no path may confirm a
 * row of a held statement until then. Rows confirmed before this rule count as
 * any confirmed row does, and the statement page names them.
 */

/** Of these rows, the ones still waiting in Review on a held statement. */
export async function heldRowIds(
  manager: EntityManager,
  workspaceId: string,
  ids: string[],
): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set();
  }
  const rows = await manager.getRepository(Transaction).find({
    where: {
      id: In(ids),
      workspaceId,
      isVerified: false,
      statement: { workspaceId, status: StatementStatus.NEEDS_REVIEW },
    },
    select: { id: true },
  });
  return new Set(rows.map(row => row.id));
}

/** The statement is held for a check until its discrepancy is confirmed. */
export function statementHeld(
  manager: EntityManager,
  workspaceId: string,
  statementId: string | null | undefined,
): Promise<boolean> {
  return statementId
    ? manager.getRepository(Statement).exists({
        where: { id: statementId, workspaceId, status: StatementStatus.NEEDS_REVIEW },
      })
    : Promise.resolve(false);
}

/** An edit that would confirm a waiting row of a held statement is refused with the reason. */
export async function assertNotConfirmingHeld(
  manager: EntityManager,
  row: Pick<Transaction, 'workspaceId' | 'statementId' | 'isVerified'>,
  edit: { isVerified?: boolean | null },
): Promise<void> {
  if (edit.isVerified !== true || row.isVerified) {
    return;
  }
  if (await statementHeld(manager, row.workspaceId, row.statementId)) {
    throw new ConflictException(appError('STATEMENT_AWAITS_CHECK'));
  }
}

/**
 * What a write that confirms a row as a side effect (a receipt approved onto its
 * bank row, an app import adopting it) sets: `{ isVerified: true }`, or nothing
 * while the row's statement is held, so the rest of the write still happens.
 */
export async function confirmUnlessHeld(
  manager: EntityManager,
  row: Pick<Transaction, 'workspaceId' | 'statementId'>,
): Promise<{ isVerified?: true }> {
  return (await statementHeld(manager, row.workspaceId, row.statementId))
    ? {}
    : { isVerified: true };
}

/** A category a document hands to the row it confirms. */
interface HandedCategory {
  categoryId?: string | null;
  categorySource?: Transaction['categorySource'] | null;
  categoryReason?: string | null;
}

/**
 * Confirms the bank row a receipt or a scan documents, filing it under the
 * document's category when one is handed over. On a held statement the
 * category is still filed but the row keeps waiting. True when the row went
 * from waiting to confirmed, so it counts from now on.
 */
export async function confirmDocumentedRow(
  manager: EntityManager,
  row: Pick<Transaction, 'id' | 'workspaceId' | 'statementId' | 'isVerified'>,
  category: HandedCategory | null,
): Promise<boolean> {
  const confirm = await confirmUnlessHeld(manager, row);
  const filed = category
    ? {
        categoryId: category.categoryId ?? null,
        categorySource: category.categorySource ?? null,
        categoryReason: category.categoryReason ?? null,
      }
    : {};
  if (confirm.isVerified || category) {
    await manager
      .getRepository(Transaction)
      .update({ id: row.id, workspaceId: row.workspaceId }, { ...confirm, ...filed });
  }
  return !row.isVerified && Boolean(confirm.isVerified);
}
