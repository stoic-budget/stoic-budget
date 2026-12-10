import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { Receipt } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { PREPAID_LOOKBACK_DAYS } from '../../e-invoices/einvoice-summary';
import { looksLikeSeller } from '../../receipts/services/receipt-transaction-match';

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

/**
 * The calendar day a `date` column holds: a row read back is its `YYYY-MM-DD`, a row about to be
 * saved is a Date the column takes by its local parts.
 */
const dayOf = (value: Date | string): number => {
  if (typeof value === 'string') return Date.parse(value.slice(0, 10));
  return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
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

  /**
   * Flags `drafts` (rows about to be saved) in place; returns how many it flagged.
   * Given the caller's transaction (`manager`), it reads on that connection:
   * one holding a lock never waits on the pool for another.
   */
  async flagRepeats(
    drafts: Transaction[],
    workspaceId: string,
    manager?: EntityManager,
  ): Promise<number> {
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
    const repository = manager?.getRepository(Transaction) ?? this.transactionRepository;
    const booked = await repository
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
    const prepaid = await this.fullyPrepaidRows(booked, workspaceId, manager);

    const taken = new Set<string>();
    let flagged = 0;
    const flag = (draft: Transaction, row: Transaction) => {
      taken.add(row.id);
      draft.isDuplicate = true;
      draft.duplicateOfId = row.id;
      draft.duplicateMatchType = 'manual_entry';
      flagged++;
    };
    // A fully prepaid e-invoice's row that a charge from the seller itself
    // could pay: another payee's row of the price does not take it (#1130).
    const sellerPaid = new Set(
      booked
        .filter(row => prepaid.has(row.id))
        .filter(row =>
          open.some(
            draft =>
              this.samePayment(draft, [row], taken).length > 0 &&
              this.paidBefore(
                row,
                draft,
                dayOf(row.transactionDate) - dayOf(draft.transactionDate),
              ),
          ),
        )
        .map(row => row.id),
    );
    // Each bank row with a booked row of its money within three days, one to
    // one: two payments of one price are two payments. The closest pairs go
    // first; then a row left over may take a pair from one that has another to
    // go to (augmenting paths), so the statement's order loses no repeat.
    const edges = open
      .flatMap(draft =>
        this.samePayment(draft, booked, taken)
          .filter(row => !sellerPaid.has(row.id) || looksLikeSeller(row.counterpartyName, draft))
          .map(row => ({
            draft,
            row,
            apart: Math.abs(dayOf(row.transactionDate) - dayOf(draft.transactionDate)),
          }))
          .filter(({ apart }) => apart <= DAYS_APART * DAY_MS),
      )
      .sort((left, right) => left.apart - right.apart);
    const near = new Map<Transaction, Transaction[]>();
    for (const { draft, row } of edges) {
      near.set(draft, [...(near.get(draft) ?? []), row]);
    }
    const holder = new Map<Transaction, Transaction>();
    const paired = new Set<Transaction>();
    for (const { draft, row } of edges) {
      if (!(holder.has(row) || paired.has(draft))) {
        holder.set(row, draft);
        paired.add(draft);
      }
    }
    const pairUp = (draft: Transaction, seen: Set<Transaction>): boolean => {
      for (const row of near.get(draft) ?? []) {
        if (seen.has(row)) {
          continue;
        }
        seen.add(row);
        const held = holder.get(row);
        if (!held || pairUp(held, seen)) {
          holder.set(row, draft);
          return true;
        }
      }
      return false;
    };
    for (const draft of open.filter(draft => !paired.has(draft))) {
      pairUp(draft, new Set());
    }
    for (const [row, draft] of holder) {
      flag(draft, row);
    }

    // Then a row booked from a fully prepaid e-invoice, still unpaired: its
    // charge may be weeks before the invoice date (#1130). Closest first.
    const pairs = open
      .filter(draft => !draft.isDuplicate)
      .flatMap(draft =>
        this.samePayment(draft, booked, taken)
          .filter(row => prepaid.has(row.id))
          .map(row => ({
            draft,
            row,
            ahead: dayOf(row.transactionDate) - dayOf(draft.transactionDate),
          }))
          .filter(({ row, ahead }) => this.paidBefore(row, draft, ahead)),
      )
      .sort((left, right) => Math.abs(left.ahead) - Math.abs(right.ahead));
    for (const { draft, row } of pairs) {
      if (!(taken.has(row.id) || draft.isDuplicate)) {
        flag(draft, row);
      }
    }
    return flagged;
  }

  /** Booked rows not yet paired that move the same money as `draft`. */
  private samePayment(
    draft: Transaction,
    booked: Transaction[],
    taken: Set<string>,
  ): Transaction[] {
    const draftSide = sideOf(draft);
    return (
      booked
        .filter(row => !taken.has(row.id) && row.currency === draft.currency)
        // Interest split off a loan payment is the loan account's own charge:
        // only that account's statement can repeat it, not any row of the price.
        .filter(row => !row.loanInterestOfId || row.walletId === draft.walletId)
        .filter(row => {
          const rowSide = sideOf(row);
          return rowSide?.side === draftSide?.side && rowSide?.cents === draftSide?.cents;
        })
    );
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
      looksLikeSeller(row.counterpartyName, draft)
    );
  }

  /** The booked rows an approved, fully prepaid e-invoice (amount due 0) stands for. */
  private async fullyPrepaidRows(
    booked: Transaction[],
    workspaceId: string,
    manager?: EntityManager,
  ): Promise<Set<string>> {
    if (booked.length === 0) {
      return new Set();
    }
    const rows = await (manager ?? this.transactionRepository.manager)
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
