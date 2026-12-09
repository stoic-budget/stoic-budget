import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  flowAmountOf,
  incomeSideSql,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import type { TopLeaderboard, TopLeaderboardQuery } from '../../contracts';
import type { MissingRate } from '../../contracts/money/rated';
import { CategoryType } from '../../entities/category.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { UNCATEGORIZED_CATEGORY_NAME } from '../categories/uncategorized-category';
import { countedTransactions } from './helpers/report-query.util';
import { toDateKey } from './helpers/report-values.util';
import { TemplateReportRowsLoader } from './template-report-rows.loader';
import {
  compareTotals,
  type LeaderboardEntry,
  previousRange,
  rowIdOf,
  sourceChannelOf,
  summarize,
} from './top-leaderboard.util';

const MAX_RECORDS = 120;
const UNKNOWN = 'Unknown';

type GroupBy = TopLeaderboardQuery['groupBy'];

interface Period {
  currency: string;
  missing: MissingRate[];
  entries: LeaderboardEntry[];
}

/**
 * The Top categories, payees and spenders tables. The rows are the ones the reports count
 * (`countedTransactions`: no transfers, no unconfirmed, duplicate or pending rows), each at its own
 * day's rate and rounded on its own, so a total here is the report's total for the same days.
 */
@Injectable()
export class TopLeaderboardReport {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly rowsLoader: TemplateReportRowsLoader,
  ) {}

  async getTopLeaderboard(
    workspaceId: string,
    query: TopLeaderboardQuery,
    selfMemberId: string | null,
  ): Promise<TopLeaderboard> {
    const current = await this.load(workspaceId, query, query.dateFrom, query.dateTo, selfMemberId);
    const byDocument = query.groupBy === 'statement';
    // No rate, no total: a figure that left a row out is not shown as if it were whole.
    const summary =
      current.missing.length === 0
        ? summarize(current.entries, current.currency, byDocument)
        : null;
    return {
      currency: current.currency,
      type: query.type,
      groupBy: query.groupBy,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      count: current.entries.length,
      missing: current.missing,
      totals: summary?.totals ?? null,
      comparison: summary ? await this.comparison(workspaceId, query, selfMemberId, current) : null,
      rows: summary?.rows ?? [],
      records: query.rowId ? recordsOf(current.entries, query.rowId) : [],
    };
  }

  /** The change against the period before; it has its own rates, so only it can leave this null. */
  private async comparison(
    workspaceId: string,
    query: TopLeaderboardQuery,
    selfMemberId: string | null,
    current: Period,
  ): Promise<TopLeaderboard['comparison']> {
    if (current.entries.length === 0) return null;
    const range = previousRange(query.dateFrom, query.dateTo);
    const before = await this.load(workspaceId, query, range.from, range.to, selfMemberId);
    if (before.missing.length > 0) return null;
    const byDocument = query.groupBy === 'statement';
    return compareTotals(
      summarize(current.entries, current.currency, byDocument).totals,
      summarize(before.entries, before.currency, byDocument).totals,
      current.currency,
    );
  }

  private async load(
    workspaceId: string,
    query: TopLeaderboardQuery,
    from: string,
    to: string,
    selfMemberId: string | null,
  ): Promise<Period> {
    const qb = countedTransactions(this.transactionRepository, workspaceId)
      .leftJoinAndSelect('transaction.category', 'category')
      .leftJoinAndSelect('transaction.statement', 'statement')
      // Money back into an expense category lowers spending: it is on the spending side.
      .andWhere(
        query.type === 'income' ? incomeSideSql('transaction') : spendingSideSql('transaction'),
      )
      .andWhere('transaction.transactionDate >= :from', { from })
      .andWhere('transaction.transactionDate <= :to', { to });
    // Another member's private rows count under the placeholder: grouped on what the viewer reads.
    const rows = redactPrivateRows(await qb.getMany(), selfMemberId).filter(
      row => flowAmountOf(row) > 0,
    );
    const face = new Map(rows.map(row => [row, signedFaceAmount(row)]));
    const money = await this.rowsLoader.toWorkspaceCurrency(workspaceId, rows, {
      netRefunds: true,
    });
    return {
      currency: money.currency,
      missing: money.missing,
      entries: rows.map(row => entryOf(row, query.groupBy, face.get(row) ?? 0)),
    };
  }
}

/** A refund (income booked to an expense category) is negative spending. */
function signedFaceAmount(row: Transaction): number {
  const refund =
    row.transactionType === TransactionType.INCOME && row.category?.type === CategoryType.EXPENSE;
  return refund ? -flowAmountOf(row) : flowAmountOf(row);
}

function labelOf(row: Transaction, groupBy: GroupBy): string {
  const name =
    groupBy === 'category'
      ? (row.category?.name ?? UNCATEGORIZED_CATEGORY_NAME)
      : groupBy === 'payee'
        ? row.counterpartyName
        : row.statement?.bankName;
  return (
    String(name ?? '').trim() || (groupBy === 'category' ? UNCATEGORIZED_CATEGORY_NAME : UNKNOWN)
  );
}

function entryOf(row: Transaction, groupBy: GroupBy, faceAmount: number): LeaderboardEntry {
  const day = toDateKey(row.transactionDate);
  return {
    label: labelOf(row, groupBy),
    color: groupBy === 'category' ? (row.category?.color ?? null) : null,
    icon: groupBy === 'category' ? (row.category?.icon ?? null) : null,
    sourceChannel: sourceChannelOf({
      cryptoWalletId: row.cryptoWalletId ?? null,
      fileType: row.statement?.fileType ?? null,
    }),
    documentId: row.statementId ?? 'manual',
    day,
    amount: row.amount ?? 0,
    id: row.id,
    faceAmount,
    currency: row.currency,
  };
}

/** The operations of one table row: newest first, in the currency they were booked in. */
function recordsOf(entries: LeaderboardEntry[], rowId: string): TopLeaderboard['records'] {
  return entries
    .filter(entry => rowIdOf(entry) === rowId)
    .sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id))
    .slice(0, MAX_RECORDS)
    .map(entry => ({
      id: entry.id,
      date: entry.day,
      sourceChannel: entry.sourceChannel,
      amount: entry.faceAmount,
      currency: entry.currency,
    }));
}
