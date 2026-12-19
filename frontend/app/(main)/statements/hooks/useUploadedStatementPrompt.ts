'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { maskedAccountNumber, statementBankLabel } from '@/app/(main)/accounts/account-types';
import {
  type Account,
  type AccountForm,
  emptyAccountForm,
  useAccountMutations,
} from '@/app/(main)/accounts/hooks/useAccounts';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import type { AccountStatement } from '@/app/lib/contracts';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import {
  forgetUploadedStatement,
  settleUploadedStatements,
  useUploadedStatementIds,
} from '../components/uploaded-statements-store';

const POLL_MS = 4000;

/** What a new account for the statement would start from: its bank, number, currency and opening balance. */
export function formFromStatement(statement: AccountStatement, namedByNumber: string): AccountForm {
  const bank = statementBankLabel(statement.bankName);
  const masked = maskedAccountNumber(statement.accountNumber) ?? statement.accountNumber;
  return {
    ...emptyAccountForm(statement.currency),
    name: bank
      ? [bank, masked].filter(Boolean).join(' ')
      : masked
        ? namedByNumber.replace('{{number}}', masked)
        : statement.fileName,
    bankName: bank ?? '',
    accountNumber: statement.accountNumber ?? '',
    openingBalance: statement.balanceStart === null ? '' : String(statement.balanceStart),
    statementIds: [statement.id],
  };
}

/**
 * The statement the person just uploaded that no account holds yet, once it is
 * read: the one to ask "which account is this?" about. Polls while it waits.
 */
export function useUploadedStatementPrompt(failedText: string) {
  const workspaceId = useWorkspaceId();
  const uploaded = useUploadedStatementIds();
  const waiting = uploaded.length > 0;
  const unlinked = useQuery({
    queryKey: queryKeys.walletsUnlinked(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/wallets/unlinked-statements',
        signal,
        contract: 'AccountStatementList',
      }),
    enabled: Boolean(workspaceId) && waiting,
    refetchInterval: waiting ? POLL_MS : false,
  });
  const { data: unlinkedData, dataUpdatedAt } = unlinked;
  useEffect(() => {
    if (unlinkedData) {
      settleUploadedStatements(
        unlinkedData.map(item => item.id),
        dataUpdatedAt,
      );
    }
  }, [unlinkedData, dataUpdatedAt]);
  const accounts = useQuery({
    queryKey: queryKeys.wallets(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/wallets', signal, contract: 'WalletList' }),
    enabled: Boolean(workspaceId) && waiting,
  });
  const mutations = useAccountMutations(failedText);
  const [creating, setCreating] = useState<AccountStatement | null>(null);

  // A read statement (it has rows) that nothing holds; one still being read is not asked about yet.
  const statement =
    (unlinked.data ?? []).find(item => uploaded.includes(item.id) && item.transactionCount > 0) ??
    null;
  const options: Account[] = (accounts.data ?? []).filter(
    account => account.isActive && statement !== null && account.currency === statement.currency,
  );

  const attach = async (accountId: string) => {
    if (statement && (await mutations.attach(accountId, [statement.id]))) {
      forgetUploadedStatement(statement.id);
    }
  };
  const create = async (form: AccountForm) => {
    if (await mutations.create(form)) {
      for (const id of form.statementIds ?? []) forgetUploadedStatement(id);
      setCreating(null);
    }
  };

  return {
    statement,
    options,
    saving: mutations.saving,
    attach,
    later: () => statement && forgetUploadedStatement(statement.id),
    creating,
    startCreating: () => setCreating(statement),
    stopCreating: () => setCreating(null),
    create,
  };
}
