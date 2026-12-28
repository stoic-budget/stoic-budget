import path from 'node:path';
import type { Repository } from 'typeorm';
import type { Receipt } from '../../entities/receipt.entity';
import type { Statement } from '../../entities/statement.entity';
import { readableReceiptIds, readableStatementIds } from '../statements/document-visibility';

/** How many documents stayed out of a pack because they hold a row only another member can read. */
export interface LeftOut {
  count: number;
}

/**
 * The documents the viewer may take the file of. A bank statement PDF or a
 * receipt scan carries every row of its document, so one owner-only row of another
 * member keeps the whole file out, whatever row of it is in the pack.
 */
export async function keepReadableStatements<T extends Pick<Statement, 'id'>>(
  repository: Repository<Statement>,
  workspaceId: string,
  statements: T[],
  viewerMemberId: string | null,
  leftOut: LeftOut,
): Promise<T[]> {
  const ids = await readableStatementIds(
    repository,
    workspaceId,
    statements.map(statement => statement.id),
    viewerMemberId,
  );
  leftOut.count += statements.filter(statement => !ids.has(statement.id)).length;
  return statements.filter(statement => ids.has(statement.id));
}

export async function keepReadableReceipts<T extends Pick<Receipt, 'id'>>(
  repository: Repository<Receipt>,
  workspaceId: string,
  receipts: T[],
  viewerMemberId: string | null,
  leftOut: LeftOut,
): Promise<T[]> {
  const ids = await readableReceiptIds(
    repository,
    workspaceId,
    receipts.map(receipt => receipt.id),
    viewerMemberId,
  );
  leftOut.count += receipts.filter(receipt => !ids.has(receipt.id)).length;
  return receipts.filter(receipt => ids.has(receipt.id));
}

/** Entry names that never repeat inside one pack. */
export function uniqueEntryNames() {
  const names = new Set<string>();
  return (base: string): string => {
    const ext = path.extname(base);
    const stem = base.slice(0, base.length - ext.length);
    let name = base;
    for (let n = 2; names.has(name); n++) {
      name = `${stem}_${n}${ext}`;
    }
    names.add(name);
    return name;
  };
}
