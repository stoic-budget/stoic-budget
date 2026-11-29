import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Receipt } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { PREPAID_LOOKBACK_DAYS } from '../../e-invoices/einvoice-summary';
import {
  RECEIPT_SAME_PAYEE_SIMILARITY,
  vendorSimilarity,
} from '../../receipts/services/receipt-transaction-match';

/** A bank row may post a few days after the payment it records. */
const DAYS_APART = 3;
const DAY_MS = 86_400_000;

/** Which side of the ledger a row moves, as cents: comparable across rows. */
function sideOf(
  row: Pick<Transaction, 'debit' | 'credit'>,
): { side: 'debit' | 'credit'; cents: number } | null {
  const debit = Number(row.debit ?? 0);
  const credit = Number(row.credit ?? 0);
  if (debit > 0) {
    return { side: 'debit', cents: Math.round(debit * 100) };
  }
  if (credit > 0) {
    return { side: 'credit', cents: Math.round(credit * 100) };
  }
  return null;
}

const dayOf = (value: Date | string): number => {
  const date = new Date(value);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

/**
 * Rows from a statement that repeat one booked by hand.
 *
 * A cash payment or an approved receipt is a transaction without a statement,
 * and it counts in every figure. When the bank statement with that payment
 * arrives, its row is the same money; the fingerprint cannot tell (it carries
 * the account, which a hand-booked row lacks). Such a row is compared by
 * currency, side, amount to the cent and a date at most three days apart, and
 * flagged as a suspected duplicate of the hand-booked row: kept, out of every
 * figure, and in Review, where "keep both" undoes it.
 */
@Injectable()
export class ManualRowDuplicateService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  /** Flags `drafts` (rows about to be saved) in place; returns how many it flagged. */
  async flagRepeats(drafts: Transaction[], workspaceId: string): Promise<number> {
    const open = drafts.filter(draft => !draft.isDuplicate && sideOf(draft));
    if (open.length === 0) {
      return 0;
    }
    const days = open.map(draft => dayOf(draft.transactionDate));
    const since = new Date(Math.min(...days) - DAYS_APART * DAY_MS);
    // A row booked from a fully prepaid e-invoice carries the invoice's date,
    // which may come weeks after the card charge the statement shows (#1130).
    const until = new Date(Math.max(...days) + PREPAID_LOOKBACK_DAYS * DAY_MS);
    const currencies = [...new Set(open.map(draft => draft.currency))];

    // Hand-booked rows: no statement, confirmed, counting, not crypto, and not
    // already standing in for a row an earlier import flagged.
    const booked = await this.transactionRepository
      .createQueryBuilder('t')
      .select([
        't.id',
        't.transactionDate',
        't.currency',
        't.counterpartyName',
        't.debit',
        't.credit',
        't.walletId',
        't.loanInterestOfId',
      ])
      .where('t.workspaceId = :workspaceId', { workspaceId })
      .andWhere('t.statementId IS NULL')
      .andWhere('t.cryptoWalletId IS NULL')
      .andWhere('t.isVerified = true')
      .andWhere('t.isDuplicate = false')
      .andWhere('t.currency IN (:...currencies)', { currencies })
      .andWhere('t.transactionDate BETWEEN :since AND :until', { since, until })
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM transactions paired WHERE paired.duplicate_of_id = t.id AND paired.is_duplicate = true)',
      )
      .getMany();
    const prepaid = await this.fullyPrepaidRows(booked, workspaceId);

    // Every pair that may be one payment, then the closest dates first, one
    // to one: two payments of one price are two payments.
    const pairs = open
      .flatMap(draft => {
        const draftSide = sideOf(draft);
        const draftDay = dayOf(draft.transactionDate);
        return (
          booked
            .filter(row => row.currency === draft.currency)
            // Interest split off a loan payment is the loan account's own charge:
            // only that account's statement can repeat it, not any row of the price.
            .filter(row => !row.loanInterestOfId || row.walletId === draft.walletId)
            .filter(row => {
              const rowSide = sideOf(row);
              return rowSide?.side === draftSide?.side && rowSide?.cents === draftSide?.cents;
            })
            .map(row => ({ draft, row, ahead: dayOf(row.transactionDate) - draftDay }))
            .filter(
              ({ row, ahead }) =>
                Math.abs(ahead) <= DAYS_APART * DAY_MS ||
                (prepaid.has(row.id) && this.paidBefore(row, draft, ahead)),
            )
        );
      })
      .sort((left, right) => Math.abs(left.ahead) - Math.abs(right.ahead));

    const taken = new Set<string>();
    const paired = new Set<Transaction>();
    let flagged = 0;
    for (const { draft, row } of pairs) {
      if (taken.has(row.id) || paired.has(draft)) {
        continue;
      }
      taken.add(row.id);
      paired.add(draft);
      draft.isDuplicate = true;
      draft.duplicateOfId = row.id;
      draft.duplicateMatchType = 'manual_entry';
      flagged++;
    }
    return flagged;
  }

  /**
   * A fully prepaid e-invoice's row carries the invoice date: the charge may be
   * up to PREPAID_LOOKBACK_DAYS earlier, but that far back only from the seller
   * itself, not a charge of the same price elsewhere (#1130).
   */
  private paidBefore(row: Transaction, draft: Transaction, ahead: number): boolean {
    return (
      ahead >= -DAYS_APART * DAY_MS &&
      ahead <= PREPAID_LOOKBACK_DAYS * DAY_MS &&
      vendorSimilarity(row.counterpartyName, draft) >= RECEIPT_SAME_PAYEE_SIMILARITY
    );
  }

  /** The booked rows an approved, fully prepaid e-invoice (amount due 0) stands for. */
  private async fullyPrepaidRows(booked: Transaction[], workspaceId: string): Promise<Set<string>> {
    if (booked.length === 0) {
      return new Set();
    }
    const rows = await this.transactionRepository.manager
      .getRepository(Receipt)
      .createQueryBuilder('r')
      .select('r.transactionId', 'transactionId')
      .where('r.workspaceId = :workspaceId', { workspaceId })
      .andWhere('r.transactionId IN (:...ids)', { ids: booked.map(row => row.id) })
      .andWhere("(r.parsed_data->'einvoice'->>'amountDue')::numeric = 0")
      .getRawMany<{ transactionId: string }>();
    return new Set(rows.map(row => row.transactionId));
  }
}
