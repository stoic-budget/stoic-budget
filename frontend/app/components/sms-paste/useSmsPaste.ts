'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { SmsTransactions } from '@/app/lib/contracts';
import { smsPasteApi } from '@/app/lib/sms-paste-api';

/** What the rows a paste made touch: the Review queue, the documents and the transactions lists. */
const TOUCHED = [['review-inbox'], ['statements'], ['transactions']];

/** Sends pasted bank messages and keeps the answer, so the rows can be taken back. */
export function useSmsPaste() {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<SmsTransactions | null>(null);
  const refresh = () =>
    Promise.all(TOUCHED.map(queryKey => queryClient.invalidateQueries({ queryKey })));

  const add = useMutation({
    mutationFn: (text: string) => smsPasteApi.create(text, crypto.randomUUID()),
    onSuccess: async answer => {
      setResult(answer);
      await refresh();
    },
  });

  const undo = useMutation({
    mutationFn: () => smsPasteApi.undo(result?.created.map(row => row.statementId) ?? []),
    onSuccess: async () => {
      setResult(null);
      await refresh();
    },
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
