import { useEffect, useState } from 'react';
import {
  type ReceiptMatchCandidate,
  type ReceiptRecord,
  type ReceiptTransactionMatch,
  receiptsApi,
} from '@/app/lib/api';

/**
 * For a receipt waiting for approval: the bank rows near its date (`nearby`,
 * best first), the suggestion the server re-ran on that read (`match`, else the
 * one stored before it answered) and that suggestion's rows (`candidates`).
 * A corrected amount, date or payee asks again, and the last answer stays on
 * screen until the next one comes: falling back to the stored suggestion in
 * between would bring back a row that is gone. Nothing is asked while
 * `enabled` is off.
 */
export function useReceiptMatchCandidates(
  receipt: Pick<ReceiptRecord, 'id' | 'parsedData' | 'metadata'>,
  enabled: boolean,
) {
  const [nearby, setNearby] = useState<ReceiptMatchCandidate[]>([]);
  const [suggestion, setSuggestion] = useState<ReceiptTransactionMatch | null>(null);
  // The receipt the answer on screen is for.
  const [answeredFor, setAnsweredFor] = useState<string | null>(null);
  const parsed = receipt.parsedData;
  const stored = receipt.metadata?.transactionMatch ?? null;
  const refreshKey = [
    stored?.computedAt,
    parsed?.amount,
    parsed?.currency,
    parsed?.date,
    parsed?.vendor,
  ].join('|');

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey asks for a fresh load.
  useEffect(() => {
    if (!enabled) {
      setNearby([]);
      setSuggestion(null);
      setAnsweredFor(null);
      return;
    }
    let active = true;
    receiptsApi
      .transactionMatches(receipt.id)
      .then(result => {
        if (!active) return;
        setNearby(result.data);
        setSuggestion(result.suggestion);
        setAnsweredFor(receipt.id);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [receipt.id, enabled, refreshKey]);

  // A row imported since the receipt arrived may match now, and one another receipt took no longer does.
  const loaded = enabled && answeredFor === receipt.id;
  const fresh = loaded ? suggestion : stored;
  const candidates = fresh ? nearby.filter(row => fresh.transactionIds.includes(row.id)) : [];
  // A suggestion whose rows the answer does not carry is nothing to act on: the rows are offered instead.
  const match = loaded && candidates.length === 0 ? null : fresh;
  return { match, candidates, nearby, loaded };
}
