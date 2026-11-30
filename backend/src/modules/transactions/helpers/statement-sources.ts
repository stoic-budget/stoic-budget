import { type EntityManager, In } from 'typeorm';
import { Statement } from '../../../entities/statement.entity';
import type { Transaction } from '../../../entities/transaction.entity';

/** What a row's statement says about it: the account and the kind of file. */
export type StatementSource = { account?: string; fileType: string };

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
    select: { id: true, accountNumber: true, fileType: true },
  });
  for (const statement of statements) {
    const account = statement.accountNumber?.trim() || undefined;
    result.set(statement.id, { account, fileType: statement.fileType });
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
