import { type EntityManager, In } from 'typeorm';
import { Statement } from '../../../entities/statement.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import { realAccountNumber } from '../../wallets/wallet-account-match';

/** What a row's statement says about it: the account, the kind of file, whether it is in the trash. */
export type StatementSource = { account?: string; fileType: string; trashed: boolean };

/** statementId → account number and file kind, for the statements the rows came from. */
export async function loadStatementSources(
  manager: EntityManager | undefined,
  transactions: Transaction[],
): Promise<Map<string, StatementSource>> {
  const ids = [...new Set(transactions.map(t => t.statementId).filter(Boolean))] as string[];
  const result = new Map<string, StatementSource>();
  // Unit tests hand in a bare repository mock without a manager; without
  // account numbers every row simply counts as "unknown account".
  if (ids.length === 0 || typeof manager?.getRepository !== 'function') {
    return result;
  }
  const statements = await manager.getRepository(Statement).find({
    where: { id: In(ids) },
    select: { id: true, accountNumber: true, fileType: true, deletedAt: true },
    withDeleted: true,
  });
  for (const statement of statements) {
    // A file that names no account (QIF, a bare CSV) is stored as 'Unknown': no account, not one called so.
    const account = realAccountNumber(statement.accountNumber) ?? undefined;
    result.set(statement.id, {
      account,
      fileType: statement.fileType,
      trashed: !!statement.deletedAt,
    });
  }
  return result;
}

/**
 * Two cards charged the same coffee on the same day are two coffees. A row
 * can only duplicate a row from the same account (an overlapping re-import)
 * or from an account we cannot name. The wallet is not used: classification
 * puts the default wallet on every row, so it would merge all accounts.
 */
export function isDifferentAccount(
  t1: Transaction,
  t2: Transaction,
  sources: Map<string, StatementSource>,
): boolean {
  const key = (t: Transaction): string | null => {
    if (t.cryptoWalletId) return `crypto:${t.cryptoWalletId}`;
    const account = t.statementId ? sources.get(t.statementId)?.account : undefined;
    return account ? `account:${account}` : null;
  };
  const key1 = key(t1);
  const key2 = key(t2);
  return key1 !== null && key2 !== null && key1 !== key2;
}

/**
 * Whether `candidate` may be an original of `row`: not a row of a statement in
 * the trash (it counts nowhere, so a repeat of it is the only copy left), not a
 * row of another account, and with `otherStatementsOnly` not a row of the same
 * statement (a repeat inside one file is the fingerprint's to tell apart).
 *
 * Parts of the same split share date, counterparty and purpose by construction,
 * and an even split makes them identical — an exact 1.0 match. They are never
 * duplicates of each other, but they stay comparable against unrelated rows.
 */
export function isComparable(
  row: Transaction,
  candidate: Transaction,
  sources: Map<string, StatementSource>,
  otherStatementsOnly: boolean,
): boolean {
  if (row.splitGroupId && row.splitGroupId === candidate.splitGroupId) return false;
  if (candidate.statementId && sources.get(candidate.statementId)?.trashed) return false;
  if (otherStatementsOnly && candidate.statementId === row.statementId) return false;
  return !isDifferentAccount(row, candidate, sources);
}
