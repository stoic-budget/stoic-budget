import { In, IsNull, Not } from 'typeorm';
import {
  generateTransactionFingerprint,
  numberRepeats,
} from '../../../common/utils/fingerprint.util';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { Wallet } from '../../../entities/wallet.entity';
import type { ImportContext } from '../targets/target.types';

/** What a row's fingerprint is made of, and where it is written once known. */
export interface FingerprintedRow {
  date: string;
  amount: number;
  type: TransactionType;
  merchant: string;
  currency: string;
  fingerprint: string;
}

/**
 * Gives each row its fingerprint in the import's account and splits off the
 * rows already in the workspace. Repeats within the file are numbered, as
 * statement uploads do: two equal coffees on one day are two payments.
 *
 * Rows imported before the account was part of the fingerprint carry the
 * account-less shape; it counts when the stored row sits in the same account
 * or in none. An import with no account also knows rows imported into any of
 * the workspace's accounts.
 */
export async function splitDuplicates<T extends FingerprintedRow>(
  ctx: Pick<ImportContext, 'manager' | 'workspaceId'> &
    Partial<Pick<ImportContext, 'replacesStatementId'>>,
  rows: T[],
  accountId: string | null,
): Promise<{ fresh: T[]; duplicates: T[] }> {
  if (!rows.length) {
    return { fresh: [], duplicates: [] };
  }
  const numbered = (accountNumber: string): string[] => {
    const shaped = rows.map(row => ({
      fingerprint: generateTransactionFingerprint({
        workspaceId: ctx.workspaceId,
        accountNumber,
        date: row.date,
        amount: row.amount,
        currency: row.currency,
        direction: row.type === TransactionType.EXPENSE ? 'debit' : 'credit',
        merchant: row.merchant,
      }),
    }));
    numberRepeats(shaped);
    return shaped.map(row => row.fingerprint);
  };
  const own = numbered(accountId ?? '');
  for (const [position, row] of rows.entries()) {
    row.fingerprint = own[position];
  }
  const legacy = accountId ? numbered('') : [];
  const accounts = accountId
    ? []
    : await ctx.manager
        .getRepository(Wallet)
        .find({ where: { workspaceId: ctx.workspaceId }, select: { id: true } });
  const inAccounts = accounts.map(account => numbered(account.id));

  const fingerprints = [...new Set([own, legacy, ...inAccounts].flat())];
  // A row in the trash counts nowhere: the same row imported again is no repeat of it.
  const scope = { workspaceId: ctx.workspaceId, fingerprint: In(fingerprints) };
  // Nor are the rows of the statement this import replaces: they go with it.
  const replaced = ctx.replacesStatementId;
  const existing = await ctx.manager.getRepository(Transaction).find({
    where: [
      { ...scope, statementId: IsNull() },
      {
        ...scope,
        statement: { deletedAt: IsNull(), ...(replaced ? { id: Not(replaced) } : {}) },
      },
    ],
    select: { fingerprint: true, walletId: true },
  });
  const seen = new Set<string>();
  const seenLegacy = new Set<string>();
  for (const item of existing) {
    if (item.fingerprint) {
      seen.add(item.fingerprint);
      if (!item.walletId || item.walletId === accountId) {
        seenLegacy.add(item.fingerprint);
      }
    }
  }
  const fresh: T[] = [];
  const duplicates: T[] = [];
  for (const [position, row] of rows.entries()) {
    const known =
      seen.has(own[position]) ||
      (accountId !== null && seenLegacy.has(legacy[position])) ||
      inAccounts.some(fingerprintsOf => seen.has(fingerprintsOf[position]));
    (known ? duplicates : fresh).push(row);
  }
  return { fresh, duplicates };
}
