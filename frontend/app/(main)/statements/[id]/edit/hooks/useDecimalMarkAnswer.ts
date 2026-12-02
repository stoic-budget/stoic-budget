'use client';

import { useEffect, useRef, useState } from 'react';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { ReprocessStatementQuery } from '@/app/lib/contracts';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { isStatementProcessingStatus } from '@/app/lib/statement-status';

export type DecimalMark = NonNullable<ReprocessStatementQuery['decimalMark']>;

const POLL_MS = 1000;
const POLL_TRIES = 60;

/** Waits until the statement is read again: it leaves `uploaded` and `processing`. */
async function untilRead(statementId: string, stillHere: () => boolean): Promise<void> {
  for (let tries = 0; tries < POLL_TRIES && stillHere(); tries++) {
    const { data } = await apiClient.get(`/statements/${statementId}`);
    if (!isStatementProcessingStatus((data as { status?: string } | null)?.status)) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
}

/**
 * The answer to "which mark is the decimal one?" for a three-decimal file: the
 * statement is read again with it, which the server keeps for the file's later
 * re-reads. `onRead` runs once the new reading is there; nothing runs, and
 * nothing is polled, once the page is gone. A refusal (rows in a filed period)
 * comes back as the server's own words, else `failedLabel`.
 */
export function useDecimalMarkAnswer(
  statementId: string,
  onRead: () => void,
  failedLabel: string,
): {
  answering: boolean;
  error: string | null;
  answer: (decimalMark: DecimalMark) => Promise<void>;
} {
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const answer = async (decimalMark: DecimalMark): Promise<void> => {
    setAnswering(true);
    setError(null);
    try {
      await apiClient.post(`/statements/${statementId}/reprocess`, undefined, {
        params: { mode: 'replace', decimalMark },
      });
      await untilRead(statementId, () => mounted.current);
      if (mounted.current) {
        // The rows read again change every figure they reach.
        invalidateFinancialData();
        onRead();
      }
    } catch (failure) {
      if (mounted.current) {
        setError(getApiErrorMessage(failure, failedLabel));
      }
    } finally {
      if (mounted.current) {
        setAnswering(false);
      }
    }
  };

  return { answering, error, answer };
}
