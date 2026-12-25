import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Repository } from 'typeorm';
import { appDefaultCurrency, currencyAsScanned } from '../../../common/utils/currency.util';
import {
  readablePrivateSql,
  redactPrivateRows,
} from '../../../common/utils/transaction-privacy.util';
import { loadCurrency } from '../../../common/utils/workspace-time-zone.util';
import { Receipt } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { Workspace } from '../../../entities/workspace.entity';
import { isFullyPrepaid, PREPAID_LOOKBACK_DAYS } from '../../e-invoices/einvoice-summary';
import {
  type MatchCandidate,
  matchPrepaidReceipt,
  matchReceiptOrAmountDue,
  RECEIPT_MULTI_DATE_WINDOW_DAYS,
  type ReceiptMatchInput,
  type ReceiptTransactionMatch,
  type ScoredCandidate,
  scoreCandidatesOrAmountDue,
} from './receipt-transaction-match';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The manual picker looks further and loosens the amount: a tip or a fee is what it is for. */
const PICKER_WINDOW_DAYS = 7;
const PICKER_LIMIT = 10;

/**
 * Finds the bank row a parsed receipt documents, so approving the receipt
 * attaches it to that row instead of booking the same expense twice. Rows
 * already documented by another receipt are never offered.
 */
@Injectable()
export class ReceiptMatchService {
  private readonly logger = new Logger(ReceiptMatchService.name);

  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
  ) {}

  private inputOf(receipt: Receipt): ReceiptMatchInput | null {
    const amount = Number(receipt.parsedData?.amount);
    const date = receipt.parsedData?.date;
    if (!Number.isFinite(amount) || amount <= 0 || !date || !/^\d{4}-\d{2}-\d{2}/.test(date)) {
      return null;
    }
    return {
      amount,
      currency: receipt.parsedData?.currency ?? null,
      date: date.slice(0, 10),
      vendor: receipt.parsedData?.vendor ?? null,
      transactionType: receipt.parsedData?.transactionType,
    };
  }

  /**
   * Unlinked, non-duplicate, non-transfer rows of the workspace around the
   * receipt's date. With a viewer, another member's private rows come as that
   * viewer sees them — date and amount, no merchant — and are scored that way.
   * With `readableBy`, another member's private rows are left out instead.
   */
  private async loadCandidates(
    receipt: Receipt,
    input: ReceiptMatchInput,
    windowDays: number,
    viewerMemberId?: string | null,
    strict = false,
    readableBy?: string | null,
  ): Promise<MatchCandidate[]> {
    const at = new Date(input.date as string).getTime();
    const query = this.transactionRepository
      .createQueryBuilder('t')
      .leftJoin('t.statement', 's')
      .where('t.workspaceId = :workspaceId', { workspaceId: receipt.workspaceId })
      .andWhere('t.isDuplicate = false')
      .andWhere('t.transferPairId IS NULL')
      .andWhere('t.splitGroupId IS NULL')
      .andWhere('(t.statementId IS NULL OR s.deletedAt IS NULL)')
      .andWhere('t.transactionDate BETWEEN :since AND :until', {
        since: new Date(at - windowDays * DAY_MS),
        until: new Date(at + windowDays * DAY_MS),
      })
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM receipts r WHERE r.transaction_id = t.id AND r.id != :receiptId AND r.deleted_at IS NULL)',
        { receiptId: receipt.id },
      );
    // A scanned receipt books its own row in its own statement. That row always
    // matches perfectly, so it would crowd out the bank row the receipt documents.
    if (receipt.statementId) {
      query.andWhere('(t.statementId IS NULL OR t.statementId != :ownStatementId)', {
        ownStatementId: receipt.statementId,
      });
    }
    if (readableBy !== undefined) {
      query.andWhere(readablePrivateSql('t', ':readableBy'), { readableBy });
    }
    const rows = await query.getMany();
    if (viewerMemberId !== undefined) {
      redactPrivateRows(rows, viewerMemberId);
    }
    // A row with no currency is in the workspace's own, so the picker never shows an empty code.
    // A suggestion is stored on the receipt, so it reads the currency strictly: when the workspace
    // cannot be read the suggestion fails instead of guessing the installation default.
    const workspaces = this.transactionRepository.manager?.getRepository(Workspace);
    const own = strict
      ? ((await loadCurrency(workspaces, receipt.workspaceId, true)) ?? '')
      : ((await loadCurrency(workspaces, receipt.workspaceId)) ?? appDefaultCurrency());
    return rows.map(row => ({
      id: row.id,
      transactionDate: row.transactionDate,
      amount: Math.abs(Number(row.amount) || Number(row.debit) || Number(row.credit) || 0),
      currency: currencyAsScanned(row.currency, own),
      counterpartyName: row.counterpartyName,
      vendorNormalized: row.vendorNormalized,
      transactionType: row.transactionType,
    }));
  }

  /** Computes the suggestion and stores it on the receipt's metadata (null when nothing fits). */
  async suggest(receipt: Receipt): Promise<ReceiptTransactionMatch | null> {
    let match: ReceiptTransactionMatch | null = null;
    try {
      match = await this.matchOf(receipt);
    } catch (error) {
      this.logger.warn(
        `Receipt match failed for ${receipt.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return this.store(receipt, match);
  }

  /**
   * `suggest` for an approve, inside its transaction: only rows `readableBy`
   * may read count (another member's private row is no row for them to attach
   * to), and a failure is the approve's, not swallowed: after a failed query
   * the transaction is aborted and every later step would fail with less to go on.
   */
  async suggestForApprove(
    receipt: Receipt,
    readableBy: string | null,
  ): Promise<ReceiptTransactionMatch | null> {
    return this.store(receipt, await this.matchOf(receipt, readableBy));
  }

  private async matchOf(
    receipt: Receipt,
    readableBy?: string | null,
  ): Promise<ReceiptTransactionMatch | null> {
    const input = this.inputOf(receipt);
    if (!input) return null;
    const prepaid = isFullyPrepaid(receipt.parsedData ?? {});
    const candidates = await this.loadCandidates(
      receipt,
      input,
      prepaid ? PREPAID_LOOKBACK_DAYS : RECEIPT_MULTI_DATE_WINDOW_DAYS,
      undefined,
      true,
      readableBy,
    );
    return prepaid
      ? matchPrepaidReceipt(input, candidates)
      : matchReceiptOrAmountDue(input, candidates, receipt.parsedData?.einvoice?.amountDue);
  }

  private store(
    receipt: Receipt,
    match: ReceiptTransactionMatch | null,
  ): ReceiptTransactionMatch | null {
    receipt.metadata = {
      ...(receipt.metadata ?? {}),
      transactionMatch: match ? { ...match, computedAt: new Date().toISOString() } : null,
    };
    return match;
  }

  /** Candidates for the manual picker, best first, as `viewerMemberId` may see them. */
  async candidates(
    receipt: Receipt,
    viewerMemberId: string | null,
  ): Promise<Array<ScoredCandidate & { candidate: MatchCandidate }>> {
    const input = this.inputOf(receipt);
    if (!input) return [];
    const rows = await this.loadCandidates(receipt, input, PICKER_WINDOW_DAYS, viewerMemberId);
    const scored = scoreCandidatesOrAmountDue(
      input,
      rows,
      receipt.parsedData?.einvoice?.amountDue,
      PICKER_WINDOW_DAYS,
    );
    const seen = new Set(scored.map(entry => entry.candidate.id));
    // Amount mismatches (a tip, a fee) still deserve a place at the bottom of the list.
    const loose = rows
      .filter(row => !seen.has(row.id))
      .map(row => ({
        candidate: row,
        score: 0,
        daysApart:
          Math.abs(
            new Date(row.transactionDate).getTime() - new Date(input.date as string).getTime(),
          ) / DAY_MS,
        vendorSimilarity: 0,
      }))
      .sort(
        (a, b) =>
          Math.abs(a.candidate.amount - input.amount) - Math.abs(b.candidate.amount - input.amount),
      );
    return [...scored, ...loose].slice(0, PICKER_LIMIT);
  }

  /** Re-runs the suggestion for one receipt and persists it. */
  async refresh(receiptId: string, workspaceId: string): Promise<Receipt | null> {
    const receipt = await this.receiptRepository.findOne({ where: { id: receiptId, workspaceId } });
    if (!receipt) return null;
    await this.suggest(receipt);
    return this.receiptRepository.save(receipt);
  }
}
