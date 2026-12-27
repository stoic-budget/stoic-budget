import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { onlyFlows } from '../../../common/utils/counted-transactions.util';
import { appDefaultCurrency, currencyAsScanned } from '../../../common/utils/currency.util';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { loadCurrency } from '../../../common/utils/workspace-time-zone.util';
import { Receipt, ReceiptStatus } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { Workspace } from '../../../entities/workspace.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { isFullyPrepaid, PREPAID_LOOKBACK_DAYS } from '../../e-invoices/einvoice-summary';
import { receiptAsSeen, unreadableRowIds } from '../helpers/readable-match';
import {
  findMultiChargeMatch,
  type MatchCandidate,
  matchPrepaidReceipt,
  matchReceiptOrAmountDue,
  RECEIPT_MATCH_DATE_WINDOW_DAYS,
  RECEIPT_MULTI_DATE_WINDOW_DAYS,
  RECEIPT_SAME_PAYEE_SIMILARITY,
  type ReceiptMatchInput,
  type ReceiptTransactionMatch,
  type ScoredCandidate,
  sameCurrency,
  sameDirection,
  scoreCandidatesOrAmountDue,
  vendorSimilarity,
} from './receipt-transaction-match';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The manual picker looks further and loosens the amount: a tip or a fee is what it is for. */
const PICKER_WINDOW_DAYS = 7;
const PICKER_LIMIT = 10;
/** Places kept for rows in another currency: a bank's descriptor may share no word with the receipt. */
const PICKER_OTHER_CURRENCY = 3;

/** A candidate row with what says who may read it. */
type CandidateRow = MatchCandidate & Pick<Transaction, 'isPrivate' | 'ownerMemberId'>;

/** The suggestion over `rows`, before anyone's privacy is considered. */
function bestMatch(
  receipt: Receipt,
  input: ReceiptMatchInput,
  rows: MatchCandidate[],
): ReceiptTransactionMatch | null {
  return isFullyPrepaid(receipt.parsedData ?? {})
    ? matchPrepaidReceipt(input, rows)
    : matchReceiptOrAmountDue(input, rows, receipt.parsedData?.einvoice?.amountDue);
}

const suggestionWindow = (receipt: Receipt): number =>
  isFullyPrepaid(receipt.parsedData ?? {}) ? PREPAID_LOOKBACK_DAYS : RECEIPT_MULTI_DATE_WINDOW_DAYS;

/**
 * Whether one of these rows, which the uploader cannot read, could be the
 * purchase. Decided without their payees, each taken for the seller: an answer
 * that changed with a payee would tell it to someone who may not read it.
 */
function couldBePurchase(
  receipt: Receipt,
  input: ReceiptMatchInput,
  rows: CandidateRow[],
): boolean {
  const unnamed = rows.map(row => ({
    ...row,
    counterpartyName: input.vendor ?? '',
    vendorNormalized: null,
  }));
  const window = isFullyPrepaid(receipt.parsedData ?? {})
    ? PREPAID_LOOKBACK_DAYS
    : RECEIPT_MATCH_DATE_WINDOW_DAYS;
  const due = receipt.parsedData?.einvoice?.amountDue;
  return (
    scoreCandidatesOrAmountDue(input, unnamed, due, window).length > 0 ||
    findMultiChargeMatch(input, unnamed) !== null
  );
}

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
   * Unlinked, non-transfer rows of the workspace around the receipt's date that
   * count as money earned or spent once confirmed (`onlyFlows`): no duplicate,
   * nothing pending at the bank or on a statement still being read, failed or
   * trashed, no crypto row the person does not count (#1795). With a viewer
   * (`null` for one who owns no row), another member's private rows are left
   * out: an approve refuses them, so they are no row to offer.
   */
  private async loadCandidates(
    receipt: Receipt,
    input: ReceiptMatchInput,
    windowDays: number,
    viewerMemberId?: string | null,
    strict = false,
  ): Promise<CandidateRow[]> {
    const at = new Date(input.date as string).getTime();
    const query = onlyFlows(
      this.transactionRepository
        .createQueryBuilder('t')
        .where('t.workspaceId = :workspaceId', { workspaceId: receipt.workspaceId }),
      't',
      { includeUnconfirmed: true, includeExcluded: true },
    )
      .andWhere('t.transferPairId IS NULL')
      .andWhere('t.splitGroupId IS NULL')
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
    const loaded = await query.getMany();
    const rows =
      viewerMemberId === undefined
        ? loaded
        : loaded.filter(row => canReadPrivate(row, viewerMemberId));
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
      isPrivate: row.isPrivate,
      ownerMemberId: row.ownerMemberId,
    }));
  }

  private async memberOf(receipt: Receipt): Promise<string | null> {
    const member = await this.transactionRepository.manager.getRepository(WorkspaceMember).findOne({
      where: { workspaceId: receipt.workspaceId, userId: receipt.userId },
      select: { id: true },
    });
    return member?.id ?? null;
  }

  /**
   * Computes the suggestion and stores it on the receipt's metadata (null when
   * nothing fits). It never names a private row the receipt's uploader cannot
   * read. When nothing they can read fits but such a row could be the purchase,
   * only that fact is kept: an approve that names no row must not book it a
   * second time.
   */
  async suggest(receipt: Receipt): Promise<ReceiptTransactionMatch | null> {
    const input = this.inputOf(receipt);
    let match: ReceiptTransactionMatch | null = null;
    let withheld = false;
    if (input) {
      try {
        const rows = await this.loadCandidates(
          receipt,
          input,
          suggestionWindow(receipt),
          undefined,
          true,
        );
        const uploader = rows.some(row => row.isPrivate) ? await this.memberOf(receipt) : null;
        const readable = rows.filter(row => canReadPrivate(row, uploader));
        const unreadable = rows.filter(row => !canReadPrivate(row, uploader));
        match = bestMatch(receipt, input, readable);
        withheld = !match && couldBePurchase(receipt, input, unreadable);
      } catch (error) {
        this.logger.warn(
          `Receipt match failed for ${receipt.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    const { transactionMatchWithheld: _, ...metadata } = receipt.metadata ?? {};
    receipt.metadata = {
      ...metadata,
      transactionMatch: match ? { ...match, computedAt: new Date().toISOString() } : null,
      ...(withheld ? { transactionMatchWithheld: true } : {}),
    };
    return match;
  }

  /**
   * The suggestion `viewerMemberId` may act on: the stored one, or, where it was
   * withheld from the uploader, the match worked out again over the rows this
   * viewer reads (the row's owner finds it).
   */
  async matchFor(
    receipt: Receipt,
    viewerMemberId: string | null,
  ): Promise<(ReceiptTransactionMatch & { computedAt: string }) | null> {
    if (!receipt.metadata?.transactionMatchWithheld) {
      return receipt.metadata?.transactionMatch ?? null;
    }
    const input = this.inputOf(receipt);
    if (!input) return null;
    const window = suggestionWindow(receipt);
    const rows = await this.loadCandidates(receipt, input, window, viewerMemberId);
    const best = bestMatch(receipt, input, rows);
    return best ? { ...best, computedAt: new Date().toISOString() } : null;
  }

  /** Candidates for the manual picker, best first, as `viewerMemberId` may see them. */
  async candidates(
    receipt: Receipt,
    viewerMemberId: string | null,
  ): Promise<Array<ScoredCandidate & { candidate: MatchCandidate }>> {
    const input = this.inputOf(receipt);
    if (!input) return [];
    const daysFrom = (row: MatchCandidate): number =>
      Math.abs(new Date(row.transactionDate).getTime() - new Date(input.date as string).getTime()) /
      DAY_MS;
    // The stored suggestion's rows always come along, even a prepaid invoice's payment weeks
    // back: the page shows a suggestion only with its rows, and offers the rest otherwise.
    const suggested = new Set((await this.matchFor(receipt, viewerMemberId))?.transactionIds ?? []);
    const prepaid = isFullyPrepaid(receipt.parsedData ?? {});
    const rows = (
      await this.loadCandidates(
        receipt,
        input,
        prepaid ? PREPAID_LOOKBACK_DAYS : PICKER_WINDOW_DAYS,
        viewerMemberId,
      )
    ).filter(row => suggested.has(row.id) || daysFrom(row) <= PICKER_WINDOW_DAYS);
    const scored = scoreCandidatesOrAmountDue(
      input,
      rows,
      receipt.parsedData?.einvoice?.amountDue,
      PICKER_WINDOW_DAYS,
    );
    const seen = new Set(scored.map(entry => entry.candidate.id));
    // Rows the amount does not match still deserve a place below: the bank charged another
    // currency, or a tip or a fee was added (#1795). The same payee goes first, then the
    // nearest amount in the receipt's currency (another currency's figure is not comparable),
    // then the nearest date. A row of the other direction is another payment.
    const amountGap = (row: MatchCandidate): number =>
      sameCurrency(input, row) ? Math.abs(row.amount - input.amount) : Number.MAX_VALUE;
    const loose = rows
      .filter(row => !seen.has(row.id) && (sameDirection(input, row) || suggested.has(row.id)))
      .map(row => ({
        candidate: row,
        score: 0,
        daysApart: daysFrom(row),
        vendorSimilarity: vendorSimilarity(input.vendor, row),
      }))
      .sort(
        (a, b) =>
          Number(b.vendorSimilarity >= RECEIPT_SAME_PAYEE_SIMILARITY) -
            Number(a.vendorSimilarity >= RECEIPT_SAME_PAYEE_SIMILARITY) ||
          amountGap(a.candidate) - amountGap(b.candidate) ||
          a.daysApart - b.daysApart,
      );
    const ranked = [...scored, ...loose];
    const top = ranked.slice(0, PICKER_LIMIT);
    // The shop's row in another currency stays in reach even when its descriptor is unlike the
    // receipt's vendor and nearer amounts fill the list: a few places go to the nearest dates.
    // Rows in another currency already listed keep their place; rows in the receipt's own
    // currency make room, from the bottom.
    const otherCurrency = (entry: ScoredCandidate) => !sameCurrency(input, entry.candidate);
    const kept = loose
      .filter(entry => otherCurrency(entry) && !top.includes(entry))
      .sort((a, b) => a.daysApart - b.daysApart)
      .slice(0, Math.max(0, PICKER_OTHER_CURRENCY - top.filter(otherCurrency).length));
    const pinned = new Set([
      ...ranked.filter(entry => suggested.has(entry.candidate.id)),
      ...top.filter(otherCurrency),
      ...kept,
    ]);
    const rest = ranked
      .filter(entry => !pinned.has(entry))
      .slice(0, Math.max(0, PICKER_LIMIT - pinned.size));
    return ranked.filter(entry => pinned.has(entry) || rest.includes(entry));
  }

  /**
   * The stored suggestion as `viewerMemberId` may act on it: one naming another
   * member's private row is no suggestion for them, since an approve refuses
   * that row (and its id is theirs to keep). They are told only that there is
   * one they cannot use, so the page does not say no row was matched.
   */
  async suggestionFor(
    receipt: Receipt,
    viewerMemberId: string | null,
  ): Promise<{ suggestion: ReceiptTransactionMatch | null; suggestionUnavailable?: true }> {
    const match = await this.matchFor(receipt, viewerMemberId);
    if (!match) {
      return receipt.metadata?.transactionMatchWithheld
        ? { suggestion: null, suggestionUnavailable: true }
        : { suggestion: null };
    }
    const hidden = await unreadableRowIds(
      this.transactionRepository,
      receipt.workspaceId,
      match.transactionIds ?? [],
      viewerMemberId,
    );
    return hidden.size > 0
      ? { suggestion: null, suggestionUnavailable: true }
      : { suggestion: match };
  }

  /** The receipt a write answers, as `viewerMemberId` may read it (see `receiptAsSeen`). */
  seenBy<T extends Receipt>(receipt: T, viewerMemberId: string | null): Promise<T> {
    return receiptAsSeen(receipt, this.transactionRepository, viewerMemberId);
  }

  seenAllBy<T extends Receipt>(receipts: T[], viewerMemberId: string | null): Promise<T[]> {
    return Promise.all(receipts.map(receipt => this.seenBy(receipt, viewerMemberId)));
  }

  /**
   * Re-runs the suggestion for one receipt and stores only that: saving the
   * whole receipt would write back what it read, undoing an edit or an approve
   * made meanwhile (#1795). An approved receipt keeps the suggestion it had.
   */
  async refresh(receiptId: string, workspaceId: string): Promise<Receipt | null> {
    const receipt = await this.receiptRepository.findOne({ where: { id: receiptId, workspaceId } });
    if (!receipt) return null;
    await this.suggest(receipt);
    const { transactionMatch = null, transactionMatchWithheld } = receipt.metadata ?? {};
    await this.receiptRepository.query(
      `UPDATE receipts
          SET metadata = ((CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END)
                - 'transactionMatchWithheld') || $1::jsonb
        WHERE id = $2 AND workspace_id = $3 AND status <> $4 AND deleted_at IS NULL`,
      [
        JSON.stringify({ transactionMatch, transactionMatchWithheld }),
        receiptId,
        workspaceId,
        ReceiptStatus.APPROVED,
      ],
    );
    return receipt;
  }
}
