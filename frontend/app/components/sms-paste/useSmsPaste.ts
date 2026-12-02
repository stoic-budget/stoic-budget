'use client';

import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { SmsTransactions } from '@/app/lib/contracts';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { pasteKey, smsPasteApi } from '@/app/lib/sms-paste-api';

/** Sends pasted bank messages and keeps the answer, so the rows can be taken back. */
export function useSmsPaste() {
  const [result, setResult] = useState<SmsTransactions | null>(null);

  const add = useMutation({
    mutationFn: (text: string) => smsPasteApi.create(text, pasteKey()),
    onSuccess: answer => {
      setResult(answer);
      // New rows feed every figure built from rows, not only the lists.
      invalidateFinancialData();
    },
  });

  // One row at a time, each dropped from the answer once it is gone: a retry
  // after a failure takes back only what is left.
  const undo = useMutation({
    mutationFn: async () => {
      for (const row of result?.created ?? []) {
        await smsPasteApi.undo(row.statementId);
        setResult(current =>
          current
            ? {
                ...current,
                created: current.created.filter(item => item.statementId !== row.statementId),
              }
            : current,
        );
      }
    },
    onSuccess: () => setResult(null),
    onSettled: () => invalidateFinancialData(),
  });

  return {
    result,
    add: add.mutate,
    adding: add.isPending,
    addError: add.error,
    undo: undo.mutate,
    undoing: undo.isPending,
    undoError: undo.error,
  };
}
