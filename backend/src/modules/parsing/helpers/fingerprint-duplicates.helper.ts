import { type EntityManager, In } from 'typeorm';
import {
  numberRepeats,
  occurrencesOf,
  placeAmongRepeats,
} from '../../../common/utils/fingerprint.util';
import type { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { isOtherProviderRow } from '../../bank-sync/bank-sync-ofx.util';
import { isOwnEntry } from '../../ledger/moved-rows';
import { setAsideTrashedHolders } from '../../transactions/helpers/set-aside-rows';
import { settleSmsCopies } from '../../transactions/helpers/sms-copies';

/**
 * Marks drafts whose fingerprint already exists — either in the workspace or
 * earlier in this same batch — as duplicates. They are still persisted (nothing
 * is silently dropped), but `isDuplicate = true` keeps them out of the unique
 * index and out of totals downstream.
 *
 * A bank-sync row the provider sent under another id than the stored row of
 * its account is another payment (two fares of one day): it is counted, under
 * the next free occurrence of the fingerprint. Imports of one account queue
 * up for this, so two never place a row on one occurrence: the unique index
 * would fail the second statement.
 */
export async function flagFingerprintDuplicates(
  /** The import's own transaction: the account's lock is held until it ends. */
  manager: Pick<EntityManager, 'query' | 'find' | 'transaction'>,
  drafts: Transaction[],
  statement: Statement,
  log: (level: string, message: string) => void,
): Promise<number> {
  const bases = new Map(drafts.map(draft => [draft, draft.fingerprint]));
  numberRepeats(drafts);
  const fingerprints = drafts
    .map(draft => draft.fingerprint)
    .filter((value): value is string => !!value);

  const workspaceId = statement.workspaceId;
  if (!(fingerprints.length && workspaceId)) {
    return 0;
  }
  await lockAccountFingerprints(manager, workspaceId, statement.accountNumber);
  // The counted row, never a copy: a repeat is flagged against the original.
  // A row in the trash counts nowhere: it is set aside first, so it is no original.
  const counted = async (list: string[]) => {
    await setAsideTrashedHolders(manager, workspaceId, list);
    return manager.find(Transaction, {
      where: { workspaceId, fingerprint: In(list), isDuplicate: false },
    });
  };

  const existing = await counted(fingerprints);

  const existingByFingerprint = new Map<string, Transaction>();
  existing.forEach(transaction => {
    if (transaction.fingerprint && !existingByFingerprint.has(transaction.fingerprint)) {
      existingByFingerprint.set(transaction.fingerprint, transaction);
    }
  });

  let flagged = 0;
  const otherPayments: Transaction[] = [];
  const isOtherPayment = (draft: Transaction, holder: Pick<Transaction, 'documentNumber'>) =>
    isOtherProviderRow(statement.accountNumber, draft.documentNumber, holder.documentNumber);

  drafts.forEach(draft => {
    if (!draft.fingerprint) {
      return;
    }

    const previous = existingByFingerprint.get(draft.fingerprint);
    if (previous && isOtherPayment(draft, previous)) {
      otherPayments.push(draft);
    } else if (previous) {
      draft.isDuplicate = true;
      draft.duplicateOfId = previous.id;
      flagged++;
    }
  });

  if (otherPayments.length) {
    const candidates = otherPayments.flatMap(draft => occurrencesOf(bases.get(draft) as string));
    const holders = await counted(candidates);
    const taken = new Set(fingerprints);
    for (const draft of otherPayments) {
      const place = placeAmongRepeats(
        bases.get(draft) as string,
        holders,
        {
          isSame: holder =>
            !!draft.documentNumber && holder.documentNumber === draft.documentNumber,
          isOther: holder => isOtherPayment(draft, holder),
        },
        taken,
      );
      draft.fingerprint = place.fingerprint;
      if (place.fingerprint) taken.add(place.fingerprint);
      if (place.duplicateOfId) {
        draft.isDuplicate = true;
        draft.duplicateOfId = place.duplicateOfId;
        flagged++;
      }
    }
  }

  if (flagged) {
    log('warn', `${flagged}/${drafts.length} transactions flagged as duplicates by fingerprint`);
  }

  return flagged;
}

/**
 * Queues the imports and bank-sync bookings of one account (`accountNumber`,
 * the provider's account id for a pull) until the caller's transaction ends:
 * each places its rows among the occurrences the one before it saved.
 */
export async function lockAccountFingerprints(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
  accountNumber: string | null | undefined,
): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `fingerprints:${workspaceId}:${accountNumber ?? ''}`,
  ]);
}

/**
 * Saves an import's rows; a bank's rows then take the place of the rows booked
 * from its text messages before them, which become their copies (see
 * `sms-copies`). A manual expense, a scan or a message is no bank's row.
 */
export async function saveImported(
  manager: EntityManager,
  statement: Pick<Statement, 'workspaceId' | 'parsingDetails'>,
  drafts: Transaction[],
): Promise<Transaction[]> {
  const rows = await manager.save(Transaction, drafts, { chunk: 200 });
  if (statement.workspaceId && !isOwnEntry(statement)) {
    await settleSmsCopies(manager, statement.workspaceId, rows);
  }
  return rows;
}
