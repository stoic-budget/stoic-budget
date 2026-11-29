import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, QueryRunner, Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import {
  Transaction,
  TransactionType,
  TransferPairSource,
} from '../../../entities/transaction.entity';
import { TransferPairRejection } from '../../../entities/transfer-pair-rejection.entity';
import { Wallet } from '../../../entities/wallet.entity';
import { rejectedPairKeys } from './transfer-pair-rejections';
import { assertFreeLeg } from './transfer-pair-writer';
import { absAmount, daysBetween, pairKey } from './transfer-pairing.matcher';
import { CANDIDATE_WINDOW_DAYS, DAY_MS, TransferPairingService } from './transfer-pairing.service';

/** Postgres: a NOWAIT lock another transaction holds. */
const LOCK_NOT_AVAILABLE = '55P03';

/** A row moved to (or from) another of the user's own accounts, from the transaction drawer. */
@Injectable()
export class TransferToAccountService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly pairing: TransferPairingService,
  ) {}

  /**
   * Marks a row as money moved to (or from) another of the user's accounts.
   * The other leg already in that account (same amount and currency, opposite
   * direction, within a week) is linked, unless the user unlinked those two
   * before; when there is none, as for cash out of an ATM into the Cash
   * account, it is booked there as a mirror (confirmed only if the row is),
   * and linked.
   *
   * One database transaction with the row locked: a second request for the
   * same row (two tabs, two members) waits, then finds it paired and is
   * refused, so it cannot book a second mirror.
   */
  async transferToAccount(
    workspaceId: string,
    transactionId: string,
    walletId: string,
  ): Promise<{ transferPairId: string; createdId: string | null }> {
    return this.transactionRepository.manager.transaction(async manager => {
      const repo = manager.getRepository(Transaction);
      const row = await repo.findOne({
        where: { id: transactionId, workspaceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) {
        throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
      }
      assertFreeLeg(row);
      const wallet = await manager
        .getRepository(Wallet)
        .findOne({ where: { id: walletId, workspaceId } });
      if (!wallet) {
        throw new NotFoundException(appError('WALLET_NOT_FOUND'));
      }
      if (row.walletId === wallet.id) {
        throw new BadRequestException(appError('TRANSFER_SAME_ACCOUNT'));
      }

      const opposite =
        row.transactionType === TransactionType.EXPENSE
          ? TransactionType.INCOME
          : TransactionType.EXPENSE;
      const existing = await this.counterpartIn(manager, workspaceId, row, wallet.id, opposite);
      const transferPairId = randomUUID();
      let createdId: string | null = null;
      if (existing) {
        await lockCounterpart(manager, workspaceId, existing.id);
        await repo.update(
          { id: existing.id, workspaceId },
          { transferPairId, transferPairSource: TransferPairSource.MANUAL },
        );
      } else {
        createdId = await this.bookMirror(repo, row, wallet, opposite, transferPairId);
      }
      await repo.update(
        { id: row.id, workspaceId },
        { transferPairId, transferPairSource: TransferPairSource.MANUAL },
      );
      return { transferPairId, createdId };
    });
  }

  /** Books the other leg in the account, already in the pair; answers its id. */
  private async bookMirror(
    repo: Repository<Transaction>,
    row: Transaction,
    wallet: Wallet,
    opposite: TransactionType,
    transferPairId: string,
  ): Promise<string> {
    const amount = absAmount(row);
    const mirror = await repo.save(
      repo.create({
        workspaceId: row.workspaceId,
        walletId: wallet.id,
        // A private row's mirror stays private, and so stays its owner's.
        ownerMemberId: row.isPrivate ? row.ownerMemberId : wallet.ownerMemberId,
        isPrivate: row.isPrivate,
        transactionDate: row.transactionDate,
        transactionType: opposite,
        amount,
        debit: opposite === TransactionType.EXPENSE ? amount : null,
        credit: opposite === TransactionType.INCOME ? amount : null,
        currency: row.currency,
        counterpartyName: row.counterpartyName,
        paymentPurpose: row.paymentPurpose,
        // Counted when the row is: a row still in Review moves nothing yet.
        isVerified: row.isVerified,
        transferPairId,
        transferPairSource: TransferPairSource.MIRROR,
      }),
    );
    return mirror.id;
  }

  /** The closest unpaired opposite row in the account, within a week, not refused before. */
  private async counterpartIn(
    manager: EntityManager,
    workspaceId: string,
    row: Transaction,
    walletId: string,
    opposite: TransactionType,
  ): Promise<Transaction | undefined> {
    const at = new Date(row.transactionDate).getTime();
    const amount = absAmount(row);
    // On the transaction's own connection: a second one per request can starve the pool.
    const rejected = await rejectedPairKeys(
      manager.getRepository(TransferPairRejection),
      workspaceId,
    );
    return (
      await this.pairing
        .unpairedQuery(workspaceId)
        .setQueryRunner(manager.queryRunner as QueryRunner)
        .andWhere('t.walletId = :walletId', { walletId })
        .andWhere('t.transactionType = :opposite', { opposite })
        .andWhere('UPPER(t.currency) = UPPER(:currency)', { currency: row.currency })
        .andWhere('t.transactionDate BETWEEN :since AND :until', {
          since: new Date(at - CANDIDATE_WINDOW_DAYS * DAY_MS),
          until: new Date(at + CANDIDATE_WINDOW_DAYS * DAY_MS),
        })
        .getMany()
    )
      .filter(
        candidate =>
          Math.abs(absAmount(candidate) - amount) < 0.005 &&
          !rejected.has(pairKey(row.id, candidate.id)),
      )
      .sort(
        (a, b) =>
          daysBetween(a.transactionDate, row.transactionDate) -
          daysBetween(b.transactionDate, row.transactionDate),
      )[0];
  }
}

/**
 * Locks the chosen counterpart without waiting, still free. A request moving
 * it the other way at the same moment holds it and waits for this row: waiting
 * here would deadlock, so this one is refused as paired meanwhile.
 */
async function lockCounterpart(
  manager: EntityManager,
  workspaceId: string,
  id: string,
): Promise<void> {
  const locked: Array<{ id: string }> = await manager
    .query(
      `SELECT id FROM transactions
        WHERE workspace_id = $1 AND id = $2
          AND transfer_pair_id IS NULL AND split_group_id IS NULL
        FOR UPDATE NOWAIT`,
      [workspaceId, id],
    )
    .catch((error: { code?: string }) => {
      if (error.code === LOCK_NOT_AVAILABLE) {
        return [];
      }
      throw error;
    });
  if (locked.length === 0) {
    throw new ConflictException(appError('TRANSACTION_PAIRED_MEANWHILE'));
  }
}
