import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { canReadPrivate } from '../../common/utils/transaction-privacy.util';
import type { ReviewInboxDocument } from '../../contracts';
import type { Transaction } from '../../entities/transaction.entity';
import { currencyMismatch } from '../parsing/helpers/statement-currency.helper';

/**
 * What a queue row shows of its statement (joined as `s`): the file, and its
 * currency beside its account's, so a statement in another currency than its
 * account says so where its rows are reviewed (#675).
 */
export function withDocument<T extends ObjectLiteral>(
  query: SelectQueryBuilder<T>,
): SelectQueryBuilder<T> {
  return query
    .addSelect(['s.id', 's.fileName', 's.fileType', 's.currency'])
    .leftJoin('s.wallet', 'sw', 'sw.workspaceId = s.workspaceId')
    .addSelect(['sw.id', 'sw.currency']);
}

export function documentOf(
  row: Transaction,
  receiptId: string | null,
  viewerMemberId: string | null,
): ReviewInboxDocument | null {
  // The file shows what the row was as plainly as its redacted descriptor.
  if (!canReadPrivate(row, viewerMemberId)) {
    return null;
  }
  const statement = row.statement;
  if (receiptId) {
    return {
      source: 'receipt',
      id: receiptId,
      fileName: statement?.fileName ?? null,
      fileType: statement?.fileType ?? null,
    };
  }
  if (!statement) {
    return null;
  }
  const mismatch = currencyMismatch(statement.currency, statement.wallet?.currency);
  return {
    source: 'statement',
    id: statement.id,
    fileName: statement.fileName,
    fileType: statement.fileType,
    ...(mismatch && { currencyMismatch: mismatch }),
  };
}
