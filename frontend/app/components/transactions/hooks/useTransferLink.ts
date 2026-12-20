'use client';

import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { fromStatementTransaction, mapApiRecordToTransaction } from '../helpers/transactionMapper';
import type { Transaction } from '../types';

export type LinkMode = 'transfer' | 'reimbursement';

const NONE_OWED: ReadonlySet<string> = new Set();

export interface UseTransferLinkResult {
  /** Counterparts the user may link by hand; null until `loadCandidates` ran. */
  candidates: Transaction[] | null;
  /** Of the candidates, the expenses someone still owes for (reimbursements only). */
  owedIds: ReadonlySet<string>;
  /** What the open picker is for. */
  mode: LinkMode;
  loadCandidates: (transactionId: string, mode?: LinkMode) => Promise<void>;
  clearCandidates: () => void;
  link: (transactionId: string, otherId: string, bookFee?: boolean) => Promise<void>;
  unlink: (transactionId: string) => Promise<void>;
  linkReimbursement: (transactionId: string, expenseId: string) => Promise<void>;
  unlinkReimbursement: (transactionId: string) => Promise<void>;
  loading: boolean;
  saving: boolean;
}

function errorMessage(error: unknown, fallback: string): string {
  // A refusal with a code ("more than the expense cost") reads in the person's language.
  if (
    (error as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code
  ) {
    return getApiErrorMessage(error, fallback);
  }
  const message = (error as { response?: { data?: { message?: string | string[] } } })?.response
    ?.data?.message;
  if (Array.isArray(message)) {
    return message[0] ?? fallback;
  }
  return message ?? fallback;
}

export function useTransferLink(onDone: () => void | Promise<void>): UseTransferLinkResult {
  const [candidates, setCandidates] = useState<Transaction[] | null>(null);
  const [owedIds, setOwedIds] = useState<ReadonlySet<string>>(NONE_OWED);
  const [mode, setMode] = useState<LinkMode>('transfer');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const t = useIntlayer('transactionsDrawer');
  const linkedText = t.transfer.toasts.linked.value;
  const unlinkedText = t.transfer.toasts.unlinked.value;
  const failedText = t.transfer.toasts.failed.value;
  const reimbursedText = t.reimbursement.toasts.linked.value;
  const unreimbursedText = t.reimbursement.toasts.unlinked.value;

  // Promise chains rather than try/finally: React Compiler skips hooks that
  // contain a `finally` clause.
  const loadCandidates = useCallback(
    async (transactionId: string, nextMode: LinkMode = 'transfer') => {
      setLoading(true);
      setMode(nextMode);
      const path =
        nextMode === 'reimbursement' ? 'reimbursement-candidates' : 'transfer-candidates';
      const url = `/transactions/:id/${path}`;
      await apiClient
        .get(`/transactions/${transactionId}/${path}`)
        // A `{ data }` page: checked raw, as apiQueryDecoded would unwrap it.
        .then(response =>
          nextMode === 'reimbursement'
            ? checkContract('ReimbursementCandidates', response.data, url)
            : checkContract('TransactionCandidates', response.data, url),
        )
        .then(page => {
          setOwedIds(
            new Set(page.data.filter(row => 'owed' in row && row.owed).map(row => row.id)),
          );
          setCandidates(
            page.data.map(row => mapApiRecordToTransaction(fromStatementTransaction(row))),
          );
        })
        .catch((error: unknown) => {
          toast.error(errorMessage(error, failedText));
        });
      setLoading(false);
    },
    [failedText],
  );

  const clearCandidates = useCallback(() => setCandidates(null), []);

  const link = useCallback(
    async (transactionId: string, otherId: string, bookFee = false) => {
      setSaving(true);
      await apiClient
        .post(`/transactions/${transactionId}/link-transfer`, {
          otherId,
          ...(bookFee ? { bookFee } : {}),
        } satisfies ContractInput<'LinkTransferBody'>)
        .then(async () => {
          toast.success(linkedText);
          setCandidates(null);
          invalidateFinancialData();
          await onDone();
        })
        .catch((error: unknown) => {
          toast.error(errorMessage(error, failedText));
        });
      setSaving(false);
    },
    [onDone, linkedText, failedText],
  );

  const unlink = useCallback(
    async (transactionId: string) => {
      setSaving(true);
      await apiClient
        .post(`/transactions/${transactionId}/unlink-transfer`)
        .then(async () => {
          toast.success(unlinkedText);
          invalidateFinancialData();
          await onDone();
        })
        .catch((error: unknown) => {
          toast.error(errorMessage(error, failedText));
        });
      setSaving(false);
    },
    [onDone, unlinkedText, failedText],
  );

  const linkReimbursement = useCallback(
    async (transactionId: string, expenseId: string) => {
      setSaving(true);
      await apiClient
        .post(`/transactions/${transactionId}/link-reimbursement`, {
          expenseId,
        } satisfies ContractInput<'LinkReimbursementBody'>)
        .then(async () => {
          toast.success(reimbursedText);
          setCandidates(null);
          invalidateFinancialData();
          await onDone();
        })
        .catch((error: unknown) => {
          toast.error(errorMessage(error, failedText));
        });
      setSaving(false);
    },
    [onDone, reimbursedText, failedText],
  );

  const unlinkReimbursement = useCallback(
    async (transactionId: string) => {
      setSaving(true);
      await apiClient
        .post(`/transactions/${transactionId}/unlink-reimbursement`)
        .then(async () => {
          toast.success(unreimbursedText);
          invalidateFinancialData();
          await onDone();
        })
        .catch((error: unknown) => {
          toast.error(errorMessage(error, failedText));
        });
      setSaving(false);
    },
    [onDone, unreimbursedText, failedText],
  );

  return {
    candidates,
    owedIds,
    mode,
    loadCandidates,
    clearCandidates,
    link,
    unlink,
    linkReimbursement,
    unlinkReimbursement,
    loading,
    saving,
  };
}
