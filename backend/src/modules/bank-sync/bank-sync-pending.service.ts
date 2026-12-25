import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Not, type Repository } from 'typeorm';
import {
  generateTransactionFingerprint,
  occurrencesOf,
  placeAmongRepeats,
} from '../../common/utils/fingerprint.util';
import { formatDay } from '../../contracts/money/day';
import { Transaction, TransactionType } from '../../entities';
import type { TransactionsPostedEvent } from '../notifications/events/notification-events';
import { lockAccountFingerprints } from '../parsing/helpers/fingerprint-duplicates.helper';
import { IntelligentDeduplicationService } from '../parsing/services/intelligent-deduplication.service';
import { TaxAssignmentService } from '../tax/tax-assignment.service';
import { deletePromotingCopies } from '../transactions/helpers/promote-copies';
import {
  lockForDirectDelete,
  lockReceiptsForDelete,
  sendBackBeforeDirectDelete,
} from '../transactions/helpers/rows-deleted-directly';
import { settleSmsCopies } from '../transactions/helpers/sms-copies';
import { ManualRowDuplicateService } from '../transactions/services/manual-row-duplicate.service';
import type { BankSyncAccountSetting } from './bank-sync.config';
import { asComparable, asParsedTransaction, isSameRowSilently } from './bank-sync-dedupe.service';
import { isOtherProviderRow, providerRowKey } from './bank-sync-ofx.util';
import { planPendingRows } from './bank-sync-pending';
import type { BankSyncTransaction } from './bank-sync-provider.interface';

export interface PendingSettlement {
  /** Rows still to import: new booked rows and new pending ones. */
  incoming: BankSyncTransaction[];
  /** Pending rows that became their booked version this pull. */
  posted: string[];
  /** Pending rows removed because they never booked. */
  removed: number;
}

/** The money fields of a pulled row, as a stored row holds them. */
function moneyOf(row: BankSyncTransaction) {
  const amount = Math.abs(row.amount);
  const out = row.amount < 0;
  return {
    // A `date` column: the provider's day, never shifted by the server's zone.
    transactionDate: formatDay(row.posted) as unknown as Date,
    amount,
    debit: out ? amount : null,
    credit: out ? null : amount,
    transactionType: out ? TransactionType.EXPENSE : TransactionType.INCOME,
  };
}

/**
 * Keeps the account's pending rows in step with the bank: a booked version
 * turns its pending row into the booked one, a row still pending takes the
 * bank's latest amount and date, and one that never books is removed.
 *
 * The pending row is turned into the booked one in place rather than replaced
 * by a new row: it is the same purchase, so everything the user did to it
 * (category, comment, tags, payee, approval, a receipt or a goal linked to it)
 * simply stays, with no list of fields to copy that a new column could miss.
 */
@Injectable()
export class BankSyncPendingService {
  private readonly logger = new Logger(BankSyncPendingService.name);

  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly deduplication: IntelligentDeduplicationService,
    private readonly taxAssignment: TaxAssignmentService,
    private readonly manualRows: ManualRowDuplicateService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  async settle(
    workspaceId: string,
    account: BankSyncAccountSetting,
    rows: BankSyncTransaction[],
    currency: string,
    now: Date,
  ): Promise<PendingSettlement> {
    const prefix = providerRowKey(account.id, '');
    const stored = (
      await this.transactionRepository.find({
        where: { workspaceId, isPending: true },
        relations: { statement: true },
      })
    ).filter(row => row.documentNumber?.startsWith(prefix));
    const plan = planPendingRows({
      accountId: account.id,
      stored,
      rows,
      known: await this.storedBookedKeys(workspaceId, account.id, rows),
      now,
      isSame: (row, candidate) =>
        isSameRowSilently(
          this.deduplication,
          asParsedTransaction(row, currency),
          asComparable(candidate as Transaction),
        ),
    });
    if (plan.post.length + plan.refresh.length + plan.remove.length === 0) {
      return { incoming: plan.incoming, posted: [], removed: 0 };
    }

    const byId = new Map(stored.map(row => [row.id, row]));
    await this.transactionRepository.manager.transaction(async manager => {
      // The receipts of the rows to remove before any row is written: an approve
      // locks its receipt and then a row, so this never waits on one in a circle.
      await lockReceiptsForDelete(manager, workspaceId, plan.remove);
      for (const { storedId, row } of plan.refresh) {
        await manager.update(
          Transaction,
          { id: storedId, workspaceId, isPending: true },
          moneyOf(row),
        );
      }
      for (const { storedId, row } of plan.post) {
        await this.post(manager, workspaceId, byId.get(storedId) as Transaction, account.id, row);
      }
      if (plan.remove.length > 0) {
        // A receipt approved onto a row that never booked goes back to Review. The
        // receipts and rows are locked first, so only rows still pending go.
        await lockForDirectDelete(manager, workspaceId, plan.remove);
        const gone = await manager.find(Transaction, {
          select: { id: true },
          where: { id: In(plan.remove), workspaceId, isPending: true },
        });
        const going = await sendBackBeforeDirectDelete(
          manager,
          workspaceId,
          gone.map(row => row.id),
        );
        await deletePromotingCopies(manager.getRepository(Transaction), workspaceId, going);
      }
    });

    const posted = plan.post.map(entry => entry.storedId);
    if (posted.length > 0) {
      // Tax was assessed on the pending amount; the booked one may differ.
      await this.taxAssignment.reassess(workspaceId, { ids: posted });
      this.eventEmitter?.emit('transactions.posted', {
        workspaceId,
        transactionIds: posted,
      } satisfies TransactionsPostedEvent);
    }
    if (plan.remove.length > 0) {
      this.logger.log(
        `Bank sync: removed ${plan.remove.length} pending rows of account ${account.id} that never booked`,
      );
    }
    return { incoming: plan.incoming, posted, removed: plan.remove.length };
  }

  /** The provider keys of listed booked rows the workspace already holds as booked rows. */
  private async storedBookedKeys(
    workspaceId: string,
    accountId: string,
    rows: BankSyncTransaction[],
  ): Promise<Set<string>> {
    const keys = rows.filter(row => !row.pending).map(row => providerRowKey(accountId, row.id));
    const known = new Set<string>();
    for (let offset = 0; offset < keys.length; offset += 500) {
      const existing = await this.transactionRepository.find({
        where: {
          workspaceId,
          isPending: false,
          documentNumber: In(keys.slice(offset, offset + 500)),
        },
        select: { documentNumber: true },
      });
      for (const row of existing) {
        if (row.documentNumber) known.add(row.documentNumber);
      }
    }
    return known;
  }

  /**
   * Makes a pending row its booked version: the bank's amount, day and id, a
   * fingerprint so a statement uploaded later recognises it, and back to
   * Review when the amount moved (an approval was given to another figure).
   */
  private async post(
    manager: EntityManager,
    workspaceId: string,
    stored: Transaction,
    accountId: string,
    row: BankSyncTransaction,
  ): Promise<void> {
    const money = moneyOf(row);
    const base = generateTransactionFingerprint({
      workspaceId,
      accountNumber: stored.statement?.accountNumber || '',
      date: String(money.transactionDate),
      amount: money.amount,
      currency: stored.currency,
      direction: money.debit === null ? 'credit' : 'debit',
      merchant: stored.counterpartyName ?? '',
    });
    const key = providerRowKey(accountId, row.id);
    await lockAccountFingerprints(manager, workspaceId, stored.statement?.accountNumber);
    // The booked row may already be in the workspace, from a statement upload
    // (same fingerprint) or booked by hand (same money within a few days): then
    // it is a duplicate of that row, as an import would have flagged it. A row
    // the bank sent under another id of this account is another payment (two
    // fares of one day): this one takes the next occurrence of the fingerprint.
    const holders = await manager.find(Transaction, {
      where: {
        workspaceId,
        fingerprint: In(occurrencesOf(base)),
        isDuplicate: false,
        id: Not(stored.id),
      },
      select: { id: true, fingerprint: true, documentNumber: true },
    });
    const { fingerprint, duplicateOfId } = placeAmongRepeats(base, holders, {
      isSame: holder => holder.documentNumber === key,
      isOther: holder => isOtherProviderRow(accountId, key, holder.documentNumber),
    });
    const draft = { ...money, currency: stored.currency, isDuplicate: false } as Transaction;
    if (!duplicateOfId) await this.manualRows.flagRepeats([draft], workspaceId, manager);
    const original = duplicateOfId
      ? { duplicateOfId }
      : draft.isDuplicate
        ? { duplicateOfId: draft.duplicateOfId, duplicateMatchType: draft.duplicateMatchType }
        : null;
    const amountMoved = Math.abs(Number(stored.amount) - money.amount) >= 0.005;
    await manager.update(
      Transaction,
      { id: stored.id, workspaceId, isPending: true },
      {
        ...money,
        isPending: false,
        documentNumber: key,
        fingerprint,
        ...(original ? { isDuplicate: true, ...original } : {}),
        ...(amountMoved ? { isVerified: false } : {}),
      },
    );
    if (!original) {
      // A bank's text message booked before the row posted is now its copy.
      await settleSmsCopies(manager, workspaceId, [
        {
          ...money,
          id: stored.id,
          currency: stored.currency,
          walletId: stored.walletId,
          isDuplicate: false,
        },
      ]);
    }
  }
}
