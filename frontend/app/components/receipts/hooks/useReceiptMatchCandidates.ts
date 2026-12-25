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
 * A corrected amount, date or payee asks again; nothing is asked while
 * `enabled` is off.
 */
export function useReceiptMatchCandidates(
  receipt: Pick<ReceiptRecord, 'id' | 'parsedData' | 'metadata'>,
  enabled: boolean,
) {
  const [nearby, setNearby] = useState<ReceiptMatchCandidate[]>([]);
  const [suggestion, setSuggestion] = useState<ReceiptTransactionMatch | null>(null);
  const [loaded, setLoaded] = useState(false);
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
    setLoaded(false);
    if (!enabled) {
      setNearby([]);
      setSuggestion(null);
      return;
    }
    let active = true;
    receiptsApi
      .transactionMatches(receipt.id)
      .then(result => {
        if (!active) return;
        setNearby(result.data);
        setSuggestion(result.suggestion);
        setLoaded(true);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [receipt.id, enabled, refreshKey]);

  // A row imported since the receipt arrived may match now, and one another receipt took no longer does.
  const match = loaded ? suggestion : stored;
  const candidates = match ? nearby.filter(row => match.transactionIds.includes(row.id)) : [];
  return { match, candidates, nearby, loaded };
}
