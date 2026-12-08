import { useMemo } from 'react';
import { toDateOnly } from '@/app/(main)/statements/components/filters/statement-filter-internals';
import {
  applyStatementsFilters,
  type StatementFilterItem,
  type StatementFilters,
} from '@/app/(main)/statements/components/filters/statement-filters';
import {
  type AnalyticsFromOption,
  formatDateISO,
} from '@/app/(main)/statements/components/shared-analytics.utils';
import {
  getBankDisplayName,
  mapReceiptToRecord,
  mapStatementToRecord,
} from '@/app/(main)/statements/components/top-spenders/helpers/top-spenders-mappers';
import type {
  TopSpenderFlowType,
  TopSpenderRecord,
} from '@/app/(main)/statements/components/top-spenders/top-spenders.types';
import type { ReceiptDocument, Transaction } from '@/app/(main)/statements/types/statement-types';
import { useIntlayer } from '@/app/i18n';

type StatementWithWorkspace = StatementFilterItem & {
  workspaceId?: string;
  workspaceName?: string;
};

type Params = {
  statements: StatementWithWorkspace[];
  /** Confirmed income and spending rows: a statement counts as the sum of its own. */
  transactions: Transaction[];
  receipts: ReceiptDocument[];
  workspaceCurrency: string;
  appliedFilters: StatementFilters;
  searchInput: string;
  activeFlowType: TopSpenderFlowType;
};

export type FromOption = AnalyticsFromOption;

export type RecordsReturn = {
  allRecords: TopSpenderRecord[];
  flowFilteredRecords: TopSpenderRecord[];
  flowRecordsWithoutDateFilter: TopSpenderRecord[];
  fromOptions: FromOption[];
  currencyOptions: string[];
};

const orMatch = (s: string | null | undefined, q: string): boolean =>
  (s ?? '').toLowerCase().includes(q);

const matchesQuery = (r: TopSpenderRecord, query: string): boolean =>
  r.company.toLowerCase().includes(query) ||
  orMatch(r.sender, query) ||
  orMatch(r.subject, query) ||
  orMatch(r.bankName, query);

const filterByQuery = (records: TopSpenderRecord[], searchInput: string): TopSpenderRecord[] => {
  const query = searchInput.trim().toLowerCase();
  if (!query) {
    return records;
  }
  return records.filter(r => matchesQuery(r, query));
};

const getUserLabel = (user: TopSpenderRecord['user'], userFallback: string): string =>
  user?.name ?? user?.email ?? userFallback;

const getUserDescription = (user: TopSpenderRecord['user']): string | null => {
  const email = user?.email;
  return email ? `@${email.split('@')[0]}` : null;
};

const buildUserOption = (record: TopSpenderRecord, userFallback: string): FromOption | null => {
  const uid = record.user?.id;
  if (!uid) {
    return null;
  }
  return {
    id: `user:${uid}`,
    label: getUserLabel(record.user, userFallback),
    description: getUserDescription(record.user),
  };
};

const buildBankOption = (bank: string): FromOption => ({
  id: `bank:${bank}`,
  label: getBankDisplayName(bank),
  description: null,
  bankName: bank,
});

const buildFromOptions = (allRecords: TopSpenderRecord[], userFallback: string): FromOption[] => {
  const seen = new Map<string, FromOption>();
  allRecords.forEach(record => {
    const userOpt = buildUserOption(record, userFallback);
    if (userOpt && !seen.has(userOpt.id)) {
      seen.set(userOpt.id, userOpt);
    }
    const bank = record.bankName;
    if (bank && !seen.has(`bank:${bank}`)) {
      seen.set(`bank:${bank}`, buildBankOption(bank));
    }
  });
  return Array.from(seen.values());
};

type Statement = Params['statements'][number];

/** Rows with no statement are one heading of their own. */
const MANUAL_ID = 'manual';
const MANUAL_STATEMENT = { id: MANUAL_ID, status: 'completed' } as Statement;

/** The day a row is counted on, read as the period filter and Top categories read it. */
const rowDay = (row: Transaction): string => {
  const day = toDateOnly(row.transactionDate);
  return day ? formatDateISO(day) : '';
};

/** What a row adds to spending and to income; a refund on a spending category takes spending off. */
const sidesOf = (row: Transaction): { spend: number; income: number } => {
  let debit = Number(row.debit) || 0;
  let credit = Number(row.credit) || 0;
  if (debit === 0 && credit === 0) {
    // A row that carries only its signed amount.
    const amount = Math.abs(Number(row.amount) || 0);
    if (row.transactionType === 'income') credit = amount;
    else debit = amount;
  }
  const refund = row.transactionType === 'income' && row.category?.type === 'expense';
  return refund ? { spend: -credit, income: 0 } : { spend: debit, income: credit };
};

/**
 * A statement as the rows of it that count: what was confirmed and is income
 * or spending, not the file's own totals (which hold rows still in Review,
 * transfers and duplicates). One part per row and side, in the row's own
 * currency and on the row's own day, so each converts and rounds on its own
 * as in Top categories and the reports. A row of no statement (typed in by
 * hand) is counted under a heading of its own. Every part of a statement
 * counts as that statement in the Operations column (`countId`).
 */
export const asCounted = (
  statements: Statement[],
  transactions: Transaction[],
): { statementId: string; part: Statement }[] => {
  const byId = new Map<string, Statement>(statements.map(statement => [statement.id, statement]));
  return transactions.flatMap(row => {
    // A row of no statement, or of one not in the list, keeps its place under a heading of its own, per workspace.
    const statementId = row.statementId ?? `${MANUAL_ID}:${row.workspaceId ?? ''}`;
    const statement = byId.get(statementId) ?? MANUAL_STATEMENT;
    const day = rowDay(row);
    const sides = sidesOf(row);
    return (['spend', 'income'] as const)
      .filter(flow => sides[flow] !== 0)
      .map(flow => ({
        statementId,
        part: {
          ...statement,
          id: `${statementId}:${row.id}:${flow}`,
          totalDebit: flow === 'spend' ? sides.spend : 0,
          totalCredit: flow === 'income' ? sides.income : 0,
          // A part is a counted row, whatever kind of document it came from: never read as a receipt.
          source: undefined,
          currency: row.currency || statement.currency,
          workspaceId: row.workspaceId ?? statement.workspaceId,
          workspaceName: row.workspaceName ?? statement.workspaceName,
          statementDateFrom: day || statement.statementDateFrom,
          statementDateTo: day || statement.statementDateTo,
        } as Statement,
      }));
  });
};

export const useTopSpendersRecords = ({
  statements,
  transactions,
  receipts,
  workspaceCurrency,
  appliedFilters,
  searchInput,
  activeFlowType,
}: Params): RecordsReturn => {
  const allRecords = useMemo<TopSpenderRecord[]>(() => {
    // Every part of one statement counts as that statement in the Operations column.
    const mappedStatements = asCounted(statements, transactions).map(({ statementId, part }) => ({
      ...mapStatementToRecord(part, workspaceCurrency),
      countId: statementId,
    }));
    // A receipt of a counted row is that row, as in Top categories: counted once, from the bank row.
    const counted = new Set(transactions.map(row => row.id));
    const mappedReceipts = receipts
      .filter(r => !(r.transactionId && counted.has(r.transactionId)))
      .map(r => mapReceiptToRecord(r, workspaceCurrency));
    return [...mappedStatements, ...mappedReceipts];
  }, [statements, transactions, receipts, workspaceCurrency]);

  const filteredRecords = useMemo(
    () =>
      filterByQuery(
        applyStatementsFilters<TopSpenderRecord>(allRecords, appliedFilters),
        searchInput,
      ),
    [allRecords, appliedFilters, searchInput],
  );

  const flowFilteredRecords = useMemo(
    () => filteredRecords.filter(r => r.flowType === activeFlowType),
    [filteredRecords, activeFlowType],
  );

  const recordsWithoutDateFilter = useMemo(
    () =>
      filterByQuery(
        applyStatementsFilters<TopSpenderRecord>(allRecords, { ...appliedFilters, date: null }),
        searchInput,
      ),
    [allRecords, appliedFilters, searchInput],
  );

  const flowRecordsWithoutDateFilter = useMemo(
    () => recordsWithoutDateFilter.filter(r => r.flowType === activeFlowType),
    [recordsWithoutDateFilter, activeFlowType],
  );

  const userFallback = useIntlayer('statementsAnalyticsRecords').userFallback.value;
  const fromOptions = useMemo(
    () => buildFromOptions(allRecords, userFallback),
    [allRecords, userFallback],
  );

  const currencyOptions = useMemo(
    () => Array.from(new Set(allRecords.map(r => r.currencyValue).filter(Boolean))),
    [allRecords],
  );

  return {
    allRecords,
    flowFilteredRecords,
    flowRecordsWithoutDateFilter,
    fromOptions,
    currencyOptions,
  };
};
