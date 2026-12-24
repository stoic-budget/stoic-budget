import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  flowAmountOf,
  incomeSideSql,
  isRefundRow,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { joinPaidBack, PAID_BACK, payeeRowOf } from '../../common/utils/repayment-payee.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import type { TopLeaderboard, TopLeaderboardQuery } from '../../contracts';
import type { MissingRate } from '../../contracts/money/rated';
import { Transaction } from '../../entities/transaction.entity';
import { UNCATEGORIZED_CATEGORY_NAME } from '../categories/uncategorized-category';
import { TagsService } from '../tags/tags.service';
import { countedTransactions } from './helpers/report-query.util';
import { toDateKey } from './helpers/report-values.util';
import { TemplateReportRowsLoader } from './template-report-rows.loader';
import {
  compareTotals,
  expandByTag,
  isTypedIn,
  type LeaderboardEntry,
  previousRange,
  rowIdOf,
  sourceChannelOf,
  summarize,
} from './top-leaderboard.util';
import { documentedByReceipt } from './top-leaderboard-receipts';

const MAX_RECORDS = 120;
const UNKNOWN = 'Unknown';

type GroupBy = TopLeaderboardQuery['groupBy'];

interface Period {
  currency: string;
  missing: MissingRate[];
  entries: LeaderboardEntry[];
  /** The underlying rows, each once: they differ from `entries` only by tag. */
  once: LeaderboardEntry[];
}

/**
 * The Top categories, payees and spenders tables. The rows are the ones the reports count
 * (`countedTransactions`: no transfers, no unconfirmed, duplicate or pending rows), each at its own
 * day's rate and rounded on its own, so a total here is the report's total for the same days.
 * By tag a row is filed under each tag it carries (as `TagsService.transactionLinks` resolves
 * them), but the overall total counts it once.
 */
@Injectable()
export class TopLeaderboardReport {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly rowsLoader: TemplateReportRowsLoader,
    private readonly tagsService: TagsService,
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
        ? summarize(current.entries, current.currency, byDocument, current.once)
        : null;
    return {
      currency: current.currency,
      type: query.type,
      groupBy: query.groupBy,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      count: current.once.length,
      missing: current.missing,
      totals: summary?.totals ?? null,
      comparison: null,
      ...(summary ? await this.comparison(workspaceId, query, selfMemberId, current) : {}),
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
  ): Promise<Pick<TopLeaderboard, 'comparison' | 'previousMissing'>> {
    if (current.once.length === 0) return { comparison: null };
    const range = previousRange(query.dateFrom, query.dateTo);
    const before = await this.load(workspaceId, query, range.from, range.to, selfMemberId);
    if (before.missing.length > 0) return { comparison: null, previousMissing: before.missing };
    const byDocument = query.groupBy === 'statement';
    const comparison = compareTotals(
      summarize(current.entries, current.currency, byDocument, current.once).totals,
      summarize(before.entries, before.currency, byDocument, before.once).totals,
      current.currency,
    );
    return { comparison };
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
      .leftJoinAndSelect('transaction.statement', 'statement');
    // By payee, money paid back for an expense nets into the expense's row: its payee and channel.
    if (query.groupBy === 'payee') {
      joinPaidBack(qb, 'transaction', { select: true }).leftJoinAndSelect(
        `${PAID_BACK}.statement`,
        `${PAID_BACK}_statement`,
      );
    }
    qb
      // Money back into an expense category lowers spending: it is on the spending side.
      .andWhere(
        query.type === 'income' ? incomeSideSql('transaction') : spendingSideSql('transaction'),
      )
      .andWhere('transaction.transactionDate >= :from', { from })
      .andWhere('transaction.transactionDate <= :to', { to });
    // Another member's private rows count under the placeholder: grouped on what the viewer reads.
    const counted = redactPrivateRows(await qb.getMany(), selfMemberId).filter(
      row => flowAmountOf(row) > 0,
    );
    const byTag = query.groupBy === 'tag';
    // A row with no tag is in no figure, so a currency only it holds needs no rate.
    const tagging = byTag ? await this.tagging(workspaceId, counted, selfMemberId) : null;
    const rows = tagging ? counted.filter(row => tagging.taggedIds.has(row.id)) : counted;
    const face = new Map(rows.map(row => [row, signedFaceAmount(row)]));
    const money = await this.rowsLoader.toWorkspaceCurrency(workspaceId, rows, {
      netRefunds: true,
    });
    const documented = await documentedByReceipt(
      this.transactionRepository.manager,
      workspaceId,
      rows.map(row => row.id),
    );
    const entries = rows.map(row =>
      entryOf(row, query.groupBy, face.get(row) ?? 0, documented.has(row.id), selfMemberId),
    );
    const expanded = tagging ? expandByTag(entries, tagging.links, tagging.tags) : null;
    return {
      currency: money.currency,
      missing: money.missing,
      entries: expanded?.entries ?? entries,
      once: expanded?.once ?? entries,
    };
  }

  /** The tags the viewer reads and the links of these rows (the tags' own query filters the workspace). */
  private async tagging(workspaceId: string, rows: Transaction[], selfMemberId: string | null) {
    const [links, tags] =
      rows.length === 0
        ? [[], []]
        : await Promise.all([
            this.tagsService.transactionLinks(
              workspaceId,
              selfMemberId,
              rows.map(row => row.id),
            ),
            this.tagsService.list(workspaceId, selfMemberId),
          ]);
    const named = new Set(tags.map(tag => tag.id));
    return {
      links,
      tags,
      taggedIds: new Set(
        links.filter(link => named.has(link.tagId)).map(link => link.transactionId),
      ),
    };
  }
}

/** A refund (`isRefundRow`) is negative spending. */
function signedFaceAmount(row: Transaction): number {
  return isRefundRow(row) ? -flowAmountOf(row) : flowAmountOf(row);
}

/**
 * A row of the statement table with no statement was typed in by hand: its label is empty, so the
 * screen names it in the reader's language (a blank bank name on a real statement stays Unknown).
 */
export function labelOf(row: Transaction, groupBy: GroupBy): string {
  if (groupBy === 'statement' && (!row.statementId || isTypedIn(row.statement?.parsingDetails))) {
    return '';
  }
  const name =
    groupBy === 'category'
      ? (row.category?.name ?? UNCATEGORIZED_CATEGORY_NAME)
      : groupBy === 'payee'
        ? row.counterpartyName
        : groupBy === 'statement'
          ? row.statement?.bankName
          : null;
  return (
    String(name ?? '').trim() || (groupBy === 'category' ? UNCATEGORIZED_CATEGORY_NAME : UNKNOWN)
  );
}

function channelOf(row: Transaction): LeaderboardEntry['sourceChannel'] {
  return sourceChannelOf({
    cryptoWalletId: row.cryptoWalletId ?? null,
    fileType: row.statement?.fileType ?? null,
    parsingDetails: row.statement?.parsingDetails,
  });
}

function entryOf(
  row: Transaction,
  groupBy: GroupBy,
  faceAmount: number,
  documented: boolean,
  viewerMemberId: string | null,
): LeaderboardEntry {
  const day = toDateKey(row.transactionDate);
  // By payee a repayment is filed under its expense's row (`payeeRowOf`); its operation keeps its own channel.
  const filedUnder = groupBy === 'payee' ? payeeRowOf(row, viewerMemberId) : row;
  const ownChannel = channelOf(row);
  return {
    label: labelOf(filedUnder, groupBy),
    color: groupBy === 'category' ? (row.category?.color ?? null) : null,
    icon: groupBy === 'category' ? (row.category?.icon ?? null) : null,
    sourceChannel: filedUnder === row ? ownChannel : channelOf(filedUnder),
    ownChannel,
    documentId: row.statementId ?? 'manual',
    day,
    amount: row.amount ?? 0,
    id: row.id,
    faceAmount,
    currency: row.currency,
    documented,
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
      sourceChannel: entry.ownChannel ?? entry.sourceChannel,
      amount: entry.faceAmount,
      currency: entry.currency,
    }));
}
