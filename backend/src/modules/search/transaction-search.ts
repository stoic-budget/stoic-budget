import type { Repository } from 'typeorm';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import type { Receipt } from '../../entities/receipt.entity';
import type { Statement } from '../../entities/statement.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { fileWithheld, withholdDescriptors } from '../statements/document-visibility';
import { isGeneratedEntryFile } from '../statements/generated-entry-file';
import { dateOnly } from '../statements/statement-date-only.util';
import { type DocumentFile, documentFile, findScanReceipts } from './document-href';

/** What tells one found row from another with the same name. */
export interface SearchResultTransaction {
  /** The booking day, `YYYY-MM-DD`: a calendar day, read as that day wherever the reader is. */
  date: string;
  /** Signed as the transactions list signs it: income up, spending down. */
  amount: number;
  currency: string;
  /** The account the row is booked on; null when it is on none. */
  account: string | null;
}

export interface TransactionSearchDeps {
  transactionRepo: Repository<Transaction>;
  statementRepo: Repository<Statement>;
  receiptRepo: Repository<Receipt>;
}

export interface TransactionHit {
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
  document: DocumentFile | null;
  transaction: SearchResultTransaction;
}

/** The signed amount, by the rule of the transactions list (`signedAmount` there). */
function signedAmount(row: Transaction): number {
  const debit = Number(row.debit ?? 0);
  const credit = Number(row.credit ?? 0);
  if (debit || credit) {
    return credit - debit;
  }
  const amount = Math.abs(Number(row.amount ?? 0));
  return row.transactionType === TransactionType.INCOME ? amount : -amount;
}

/**
 * Every found row opens the transactions list on its own day, narrowed to its
 * name, with the row ringed (`useAttentionFocus`). The list pages by 50, so a
 * month (or a busy payee's month) could push the row to page two; one day and
 * one name leave it there only past 50 rows of that name on that day. A row of
 * a statement, of a receipt or typed in by hand opens the same way: its
 * document is one click away from the row's drawer.
 */
function transactionHref(row: Transaction, day: string): string {
  const params = new URLSearchParams({ day });
  const name = row.counterpartyName?.trim() || row.paymentPurpose?.trim();
  if (name) {
    params.set('q', name);
  }
  params.set('focus', `transaction:${row.id}`);
  return `/statements/transactions?${params.toString()}`;
}

export async function searchTransactions(
  deps: TransactionSearchDeps,
  workspaceId: string,
  needle: string,
  limit: number,
  viewerMemberId: string | null,
): Promise<TransactionHit[]> {
  const rows = await deps.transactionRepo
    .createQueryBuilder('t')
    .leftJoinAndSelect('t.statement', 's')
    .leftJoinAndSelect('t.wallet', 'w')
    .where('t.workspaceId = :workspaceId', { workspaceId })
    // Rows entered by hand have no statement; a row of a trashed one stays hidden.
    .andWhere('(t.statementId IS NULL OR s.deletedAt IS NULL)')
    .andWhere('(LOWER(t.counterpartyName) LIKE :needle OR LOWER(t.paymentPurpose) LIKE :needle)', {
      needle,
    })
    // Matching on what another member's private row was would give it away
    // even with the text blanked: the hit itself is the answer.
    .andWhere(readablePrivateSql('t'), { [PRIVACY_VIEWER_PARAM]: viewerMemberId })
    .orderBy('t.transactionDate', 'DESC')
    .take(limit)
    .getMany();
  if (rows.length === 0) {
    return [];
  }

  const statements = rows.flatMap(row => (row.statement ? [row.statement] : []));
  // A document with a row only another member can read shows no name here either.
  await withholdDescriptors(deps.statementRepo, workspaceId, statements, viewerMemberId);
  const receipts = await findScanReceipts(deps.receiptRepo, workspaceId, statements);
  return rows.map(row => {
    const date = dateOnly(row.transactionDate) ?? '';
    const purpose = row.paymentPurpose?.trim() || null;
    const statement = row.statement;
    return {
      id: row.id,
      title: row.counterpartyName,
      // The purpose only when it says something the name does not.
      subtitle:
        purpose && purpose.toLowerCase() !== row.counterpartyName?.trim().toLowerCase()
          ? purpose
          : null,
      href: transactionHref(row, date),
      document:
        statement && !fileWithheld(statement) && !isGeneratedEntryFile(statement)
          ? documentFile(statement, receipts)
          : null,
      transaction: {
        date,
        amount: signedAmount(row),
        currency: row.currency,
        account: row.wallet?.name?.trim() || null,
      },
    };
  });
}
