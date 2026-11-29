import { useMemo } from 'react';
import {
  applyStatementsFilters,
  type StatementFilterItem,
  type StatementFilters,
} from '@/app/(main)/statements/components/filters/statement-filters';
import type { AnalyticsFromOption } from '@/app/(main)/statements/components/shared-analytics.utils';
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

type CountedPart = { debit: number; credit: number; from: string; to: string };

/** The day a row is counted on; its first seven characters are the month. */
const rowDay = (row: Transaction): string => (row.transactionDate ?? '').slice(0, 10);

const addRow = (part: CountedPart, row: Transaction, day: string): void => {
  part.debit += Number(row.debit) || 0;
  part.credit += Number(row.credit) || 0;
  if (day && (!part.from || day < part.from)) part.from = day;
  if (day && day > part.to) part.to = day;
};

/** A statement's part: its spending or its income in one month, dated by its own rows. */
const toPart = (
  statement: Params['statements'][number],
  key: string,
  part: CountedPart,
  flow: TopSpenderFlowType,
): Params['statements'][number] => ({
  ...statement,
  id: `${statement.id}:${key}:${flow}`,
  totalDebit: flow === 'spend' ? part.debit : 0,
  totalCredit: flow === 'income' ? part.credit : 0,
  statementDateFrom: part.from || statement.statementDateFrom,
  statementDateTo: part.to || statement.statementDateTo,
});

/**
 * A statement as the rows of it that count: what was confirmed and is income
 * or spending, not the file's own totals (which hold rows still in Review,
 * transfers and duplicates). A row an approved receipt stands for is left to
 * the receipt, so a scan or an attached receipt is counted once. A statement
 * with no such row is not shown. Each month of a statement is counted in that
 * month by its rows' own dates (as Top categories does), and its income apart
 * from its spending, so a statement over several months is not all filed under
 * the month it ends.
 */
const asCounted = (
  statements: Params['statements'],
  transactions: Transaction[],
  receipts: ReceiptDocument[],
): Params['statements'] => {
  const byReceipt = new Set(receipts.map(receipt => receipt.transactionId).filter(Boolean));
  const parts = new Map<string, Map<string, CountedPart>>();
  for (const row of transactions) {
    if (!row.statementId || byReceipt.has(row.id)) continue;
    const day = rowDay(row);
    const months = parts.get(row.statementId) ?? new Map<string, CountedPart>();
    const key = day.slice(0, 7);
    const part = months.get(key) ?? { debit: 0, credit: 0, from: '', to: '' };
    addRow(part, row, day);
    months.set(key, part);
    parts.set(row.statementId, months);
  }
  return statements.flatMap(statement =>
    Array.from(parts.get(statement.id) ?? [], ([key, part]) => [
      ...(part.debit > 0 ? [toPart(statement, key, part, 'spend')] : []),
      ...(part.credit > 0 ? [toPart(statement, key, part, 'income')] : []),
    ]).flat(),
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
    const mappedStatements = asCounted(statements, transactions, receipts).map(item =>
      mapStatementToRecord(item, workspaceCurrency),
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
