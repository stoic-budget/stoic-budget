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

type CountedPart = { debit: number; credit: number };
type Statement = Params['statements'][number];

/** The day a row is counted on, read as the period filter and Top categories read it. */
const rowDay = (row: Transaction): string => {
  const day = toDateOnly(row.transactionDate);
  return day ? formatDateISO(day) : '';
};

/** A statement's part: its spending or its income on one day, dated by that day. */
const toPart = (
  statement: Statement,
  day: string,
  part: CountedPart,
  flow: TopSpenderFlowType,
): Statement => ({
  ...statement,
  id: `${statement.id}:${day}:${flow}`,
  totalDebit: flow === 'spend' ? part.debit : 0,
  totalCredit: flow === 'income' ? part.credit : 0,
  statementDateFrom: day || statement.statementDateFrom,
  statementDateTo: day || statement.statementDateTo,
});

/**
 * A statement as the rows of it that count: what was confirmed and is income
 * or spending, not the file's own totals (which hold rows still in Review,
 * transfers and duplicates). A row an approved receipt stands for is left to
 * the receipt, so a scan or an attached receipt is counted once. A statement
 * with no such row is not shown. The rows are summed per day of their own date
 * (the period filter then counts each by that date, as Top categories does),
 * income apart from spending, so a statement over several months or a pay
 * period is not all filed under the day it ends.
 */
export const asCounted = (
  statements: Statement[],
  transactions: Transaction[],
  receipts: ReceiptDocument[],
): { statementId: string; part: Statement }[] => {
  const byReceipt = new Set(receipts.map(receipt => receipt.transactionId).filter(Boolean));
  const parts = new Map<string, Map<string, CountedPart>>();
  for (const row of transactions) {
    if (!row.statementId || byReceipt.has(row.id)) continue;
    const day = rowDay(row);
    const days = parts.get(row.statementId) ?? new Map<string, CountedPart>();
    const part = days.get(day) ?? { debit: 0, credit: 0 };
    // Money back on a spending category takes spending off, as the reports count it.
    const refund = row.transactionType === 'income' && row.category?.type === 'expense';
    if (refund) {
      part.debit -= Number(row.credit) || 0;
    } else {
      part.debit += Number(row.debit) || 0;
      part.credit += Number(row.credit) || 0;
    }
    days.set(day, part);
    parts.set(row.statementId, days);
  }
  return statements.flatMap(statement =>
    Array.from(parts.get(statement.id) ?? [], ([day, part]) =>
      (['spend', 'income'] as const)
        .filter(flow => (flow === 'spend' ? part.debit : part.credit) !== 0)
        .map(flow => ({ statementId: statement.id, part: toPart(statement, day, part, flow) })),
    ).flat(),
  );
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
    const mappedStatements = asCounted(statements, transactions, receipts).map(
      ({ statementId, part }) => ({
        ...mapStatementToRecord(part, workspaceCurrency),
        countId: statementId,
      }),
    );
    const mappedReceipts = receipts.map(r => mapReceiptToRecord(r, workspaceCurrency));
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
