import {
  numberRepeats,
  occurrencesOf,
  placeAmongRepeats,
} from '../../../common/utils/fingerprint.util';
import type { Statement } from '../../../entities/statement.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import { isOtherProviderRow } from '../../bank-sync/bank-sync-ofx.util';
import type { TransactionFingerprintService } from '../../transactions/services/transaction-fingerprint.service';

/**
 * Marks drafts whose fingerprint already exists — either in the workspace or
 * earlier in this same batch — as duplicates. They are still persisted (nothing
 * is silently dropped), but `isDuplicate = true` keeps them out of the unique
 * index and out of totals downstream.
 *
 * A bank-sync row the provider sent under another id than the stored row of
 * its account is another payment (two fares of one day): it is counted, under
 * the next free occurrence of the fingerprint.
 */
export async function flagFingerprintDuplicates(
  fingerprintService: Pick<TransactionFingerprintService, 'findByFingerprints'>,
  drafts: Transaction[],
  statement: Statement,
  log: (level: string, message: string) => void,
): Promise<number> {
  const bases = new Map(drafts.map(draft => [draft, draft.fingerprint]));
  numberRepeats(drafts);
  const fingerprints = drafts
    .map(draft => draft.fingerprint)
    .filter((value): value is string => !!value);

  if (!(fingerprints.length && statement.workspaceId)) {
    return 0;
  }

  const existing = await fingerprintService.findByFingerprints(statement.workspaceId, fingerprints);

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
    const holders = await fingerprintService.findByFingerprints(statement.workspaceId, candidates);
    const taken = new Set(fingerprints);
    for (const draft of otherPayments) {
      const place = placeAmongRepeats(
        bases.get(draft) as string,
        holders,
        holder => isOtherPayment(draft, holder),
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
