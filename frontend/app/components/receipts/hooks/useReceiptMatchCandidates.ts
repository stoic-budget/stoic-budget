import { useEffect, useState } from 'react';
import {
  type ReceiptMatchCandidate,
  type ReceiptRecord,
  type ReceiptTransactionMatch,
  receiptsApi,
} from '@/app/lib/api';

export type ReceiptMatches = ReturnType<typeof useReceiptMatchCandidates>;

/**
 * For a receipt waiting for approval: the bank rows near its date (`nearby`,
 * best first), the suggestion the server re-ran on that read (`match`, else the
 * one stored before it answered) and that suggestion's rows (`candidates`).
 * A corrected amount, date or payee asks again, and the last answer stays on
 * screen until the next one comes: falling back to the stored suggestion in
 * between would bring back a row that is gone. Nothing is asked for an
 * approved receipt, nor before the receipt has loaded.
 *
 * `approveBody` is what the page's own "Approve receipt" sends: the row the
 * match box shows, or a new transaction while the rows are offered instead
 * (#1795) — never the server's stored suggestion, which may be a row the screen
 * does not show. Before the first answer, when the read failed, or when the
 * stored suggestion names a row this person may not read (`unavailable`: that
 * row may count the purchase already), it leaves the choice to the server,
 * which uses its stored suggestion only when the viewer may read it and the
 * row still counts, and otherwise refuses by name.
 */
export function useReceiptMatchCandidates(
  receipt: Pick<
    ReceiptRecord,
    'id' | 'parsedData' | 'metadata' | 'status' | 'transactionId'
  > | null,
) {
  const enabled = Boolean(receipt) && !(receipt?.status === 'approved' && receipt.transactionId);
  const receiptId = receipt?.id ?? null;
  const [nearby, setNearby] = useState<ReceiptMatchCandidate[]>([]);
  const [suggestion, setSuggestion] = useState<ReceiptTransactionMatch | null>(null);
  const [suggestionUnavailable, setSuggestionUnavailable] = useState(false);
  // The receipt the answer on screen is for.
  const [answeredFor, setAnsweredFor] = useState<string | null>(null);
  const parsed = receipt?.parsedData;
  const stored = receipt?.metadata?.transactionMatch ?? null;
  const refreshKey = [
    stored?.computedAt,
    parsed?.amount,
    parsed?.currency,
    parsed?.date,
    parsed?.vendor,
  ].join('|');

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey asks for a fresh load.
  useEffect(() => {
    if (!(enabled && receiptId)) {
      setNearby([]);
      setSuggestion(null);
      setSuggestionUnavailable(false);
      setAnsweredFor(null);
      return;
    }
    let active = true;
    receiptsApi
      .transactionMatches(receiptId)
      .then(result => {
        if (!active) return;
        setNearby(result.data);
        setSuggestion(result.suggestion);
        setSuggestionUnavailable(result.suggestionUnavailable === true);
        setAnsweredFor(receiptId);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [receiptId, enabled, refreshKey]);

  // A row imported since the receipt arrived may match now, and one another receipt took no longer does.
  const loaded = enabled && answeredFor === receiptId;
  const fresh = loaded ? suggestion : stored;
  const candidates = fresh ? nearby.filter(row => fresh.transactionIds.includes(row.id)) : [];
  // A suggestion whose rows the answer does not carry is nothing to act on: the rows are offered instead.
  const match = loaded && candidates.length === 0 ? null : fresh;
  const unavailable = loaded && suggestionUnavailable;
  const approveBody: { transactionId?: string | null } =
    loaded && !unavailable ? { transactionId: match ? (candidates[0]?.id ?? null) : null } : {};
  return { match, candidates, nearby, loaded, unavailable, approveBody };
}
