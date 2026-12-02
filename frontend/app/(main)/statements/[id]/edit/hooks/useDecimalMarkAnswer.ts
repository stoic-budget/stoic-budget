'use client';

import { useState } from 'react';
import apiClient from '@/app/lib/api';
import type { ReprocessStatementQuery } from '@/app/lib/contracts';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { isStatementProcessingStatus } from '@/app/lib/statement-status';

export type DecimalMark = NonNullable<ReprocessStatementQuery['decimalMark']>;

const POLL_MS = 1000;
const POLL_TRIES = 60;

/** Waits until the statement is read again: it leaves `uploaded` and `processing`. */
async function untilRead(statementId: string): Promise<void> {
  for (let tries = 0; tries < POLL_TRIES; tries++) {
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
 * re-reads. `onRead` runs once the new reading is there.
 */
export function useDecimalMarkAnswer(
  statementId: string,
  onRead: () => void,
): { answering: boolean; failed: boolean; answer: (decimalMark: DecimalMark) => Promise<void> } {
  const [answering, setAnswering] = useState(false);
  const [failed, setFailed] = useState(false);

  const answer = async (decimalMark: DecimalMark): Promise<void> => {
    setAnswering(true);
    setFailed(false);
    try {
      await apiClient.post(`/statements/${statementId}/reprocess`, null, {
        params: { mode: 'replace', decimalMark },
      });
      await untilRead(statementId);
      // The rows read again change every figure they reach.
      invalidateFinancialData();
      onRead();
    } catch {
      setFailed(true);
    } finally {
      setAnswering(false);
    }
  };

  return { answering, failed, answer };
}
