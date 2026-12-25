import { useEffect, useState } from 'react';
import {
  type ReceiptMatchCandidate,
  type ReceiptTransactionMatch,
  receiptsApi,
} from '@/app/lib/api';

/**
 * The bank rows a receipt waiting for approval may document, best first, and
 * the suggestion the server stored with them. Loaded again when `refreshKey`
 * changes (a corrected amount or date); nothing is loaded while `enabled` is off.
 */
export function useReceiptMatchCandidates(receiptId: string, enabled: boolean, refreshKey: string) {
  const [candidates, setCandidates] = useState<ReceiptMatchCandidate[]>([]);
  const [suggestion, setSuggestion] = useState<ReceiptTransactionMatch | null>(null);
  const [loaded, setLoaded] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey asks for a fresh load.
  useEffect(() => {
    setLoaded(false);
    if (!enabled) {
      setCandidates([]);
      setSuggestion(null);
      return;
    }
    let active = true;
    receiptsApi
      .transactionMatches(receiptId)
      .then(result => {
        if (!active) return;
        setCandidates(result.data);
        setSuggestion(result.suggestion);
        setLoaded(true);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [receiptId, enabled, refreshKey]);

  return { candidates, suggestion, loaded };
}
