import { ConflictException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { Statement, StatementStatus } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { fileWithheld, withholdDescriptors } from '../../statements/document-visibility';

/**
 * A statement held for a check (`needs_review`: its balance does not add up, or
 * it may have been misread) promises on its page that its rows stay out until
 * someone presses "Confirm discrepancy" there (#1770). Rows still waiting in
 * Review stay out because nothing counts unconfirmed; so no path may confirm a
 * row of a held statement until then. Rows confirmed before this rule count as
 * any confirmed row does, and the statement page names them.
 */

/**
 * A statement held for a check, as an answer names it: the page to open and its file,
 * or null when the reader may open the statement but its file name is another
 * member's to see (`withholdDescriptors`, as the statements list shows it).
 */
export interface HeldStatement {
  id: string;
  name: string | null;
}

/**
 * Rows left waiting because their statement is held, the statements that hold them,
 * and the ids of those in the trash (counted in the answer, not linked: no page to open).
 */
export interface HeldRows {
  ids: Set<string>;
  statements: HeldStatement[];
  trashed: Set<string>;
}

/**
 * Of these rows, the ones still waiting in Review on a held statement, one in
 * the trash included (`statementHeld` reads it the same way). Another member's
 * private row is left out: the reader is told nothing about it. In Review's own
 * picks the edit skips it as theirs to confirm; a scan settling onto one does
 * leave it waiting for the hold, but naming that would tell the reader about a
 * row that is not theirs to see. A statement whose file the reader may not read
 * is answered with its id and no name; one in the trash is only counted.
 */
export async function heldRows(
  manager: EntityManager,
  workspaceId: string,
  ids: string[],
  viewerMemberId: string | null,
): Promise<HeldRows> {
  if (ids.length === 0) {
    return { ids: new Set(), statements: [], trashed: new Set() };
  }
  const found = await manager.getRepository(Transaction).find({
    where: {
      id: In(ids),
      workspaceId,
      isVerified: false,
      statement: { workspaceId, status: StatementStatus.NEEDS_REVIEW },
    },
    relations: { statement: true },
    select: {
      id: true,
      isPrivate: true,
      ownerMemberId: true,
      statement: { id: true, fileName: true, deletedAt: true },
    },
  });
  const rows = found.filter(row => canReadPrivate(row, viewerMemberId));
  const statements = new Map<string, { id: string; fileName: string }>();
  const trashed = new Set<string>();
  for (const { statement } of rows) {
    if (statement?.deletedAt) trashed.add(statement.id);
    else if (statement) {
      statements.set(statement.id, { id: statement.id, fileName: statement.fileName });
    }
  }
  const shown = await withholdDescriptors(
    manager.getRepository(Statement),
    workspaceId,
    [...statements.values()],
    viewerMemberId,
  );
  return {
    ids: new Set(rows.map(row => row.id)),
    statements: shown.map(item => ({
      id: item.id,
      name: fileWithheld(item) ? null : item.fileName,
    })),
    trashed,
  };
}

/** Two sets of held rows as one, each statement named once. */
export function joinHeld(first: HeldRows, second: HeldRows): HeldRows {
  const statements = new Map([...first.statements, ...second.statements].map(s => [s.id, s]));
  return {
    ids: new Set([...first.ids, ...second.ids]),
    statements: [...statements.values()],
    trashed: new Set([...first.trashed, ...second.trashed]),
  };
}

/**
 * A bulk edit as Review does it: a row of a held statement keeps every other
 * field the edit sets and is only not confirmed, instead of the whole edit
 * being refused (`assertNotConfirmingHeld`) and dropped.
 */
export async function withoutHeldConfirms<
  T extends { id: string; updates: { isVerified?: boolean | null } },
>(
  manager: EntityManager,
  workspaceId: string,
  items: T[],
  viewerMemberId: string | null,
): Promise<T[]> {
  const confirming = items.filter(item => item.updates.isVerified === true).map(item => item.id);
  const held = (await heldRows(manager, workspaceId, confirming, viewerMemberId)).ids;
  return items.map(item => {
    if (!held.has(item.id)) return item;
    const { isVerified: _skipped, ...updates } = item.updates;
    return { ...item, updates };
  });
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
