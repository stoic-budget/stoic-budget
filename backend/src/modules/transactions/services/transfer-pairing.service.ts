import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { onlyWritableBy } from '../../../common/utils/private-row-writes.util';
import {
  Transaction,
  TransactionType,
  TransferPairKind,
  TransferPairSource,
} from '../../../entities/transaction.entity';
import { TransferPairRejection } from '../../../entities/transfer-pair-rejection.entity';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../../exchange-rates/rate-lookup';
import { assertUnlinkAllowed } from '../helpers/pair-guards';
import { LONE_MOVE_WHERE, linkToLoneMove, offerable } from './transfer-pair-lone-move';
import { forgetRejection, rejectedPairKeys, unlinkAndRemember } from './transfer-pair-rejections';
import { assertFreeLeg, PAIRABLE_STATEMENT, writeTransferPairs } from './transfer-pair-writer';
import {
  absAmount,
  accountKey,
  daysBetween,
  matchTransferPairs,
  type RateLookup,
  TRANSFER_DATE_WINDOW_DAYS,
} from './transfer-pairing.matcher';

/** The manual picker looks further than the matcher: a fee or a slow bank is exactly what it is for. */
export const CANDIDATE_WINDOW_DAYS = 7;
/** Expense reports get paid back weeks later. */
const REIMBURSEMENT_WINDOW_DAYS = 45;
const CANDIDATE_LIMIT = 10;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface TransferPairingResult {
  /** Pairs the matcher proposed. */
  found: number;
  /** Pairs actually written; lower than `found` only when another run got there first. */
  paired: number;
}

@Injectable()
export class TransferPairingService {
  private readonly logger = new Logger(TransferPairingService.name);

  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(TransferPairRejection)
    private readonly rejections: Repository<TransferPairRejection>,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  private lookupRateIn(workspaceId: string): RateLookup {
    return (from, to, date) => rateOrNull(this.exchangeRatesService, from, to, workspaceId, date);
  }

  /**
   * Rows that may still take part in a pair, with the account their statement
   * came from. Rows marked `rejected` (unlinked before refusals were kept per
   * pair, so their partner is unknown) stay out of automatic runs but remain
   * available to the manual picker. A pair unlinked since then is skipped by
   * the matcher instead; see `transfer_pair_rejections`.
   */
  unpairedQuery(
    workspaceId: string,
    options: { includeRejected?: boolean; includeLoneMoves?: boolean; writer?: string | null } = {},
  ) {
    const query = this.transactionRepository
      .createQueryBuilder('t')
      .leftJoin('t.statement', 's')
      .addSelect(['s.id', 's.accountNumber', 's.walletId'])
      .where('t.workspaceId = :workspaceId', { workspaceId })
      // A pending row may never book; its booked version is the one to pair.
      .andWhere('t.isDuplicate = false AND t.isPending = false')
      .andWhere('t.splitGroupId IS NULL')
      // A dividend is linked to its investment account without a pair: it is
      // income, and pairing it with some transfer would make it vanish.
      // The manual picker also offers a crypto move paired only with itself (#695).
      .andWhere(
        `(t.transferPairId IS NULL${options.includeLoneMoves ? ` OR ${LONE_MOVE_WHERE}` : ''}) AND t.investmentAccountId IS NULL`,
      )
      // Interest split off a loan payment is spending, never a leg of some transfer.
      .andWhere('t.reimbursementOfId IS NULL AND t.loanInterestOfId IS NULL')
      .andWhere(PAIRABLE_STATEMENT.where, PAIRABLE_STATEMENT.params);
    // Pairing writes both legs: another member's private row is nobody else's to pair.
    onlyWritableBy(query, 't', options.writer);
    if (!options.includeRejected) {
      query.andWhere('(t.transferPairSource IS NULL OR t.transferPairSource != :rejected)', {
        rejected: TransferPairSource.REJECTED,
      });
    }
    return query;
  }

  /**
   * Proposes pairs for the workspace, or only for the rows of one statement
   * (the import hook), against every unpaired row in the surrounding window.
   */
  async detect(workspaceId: string, statementId?: string, viewer: string | null = null) {
    const toCheckQuery = this.unpairedQuery(workspaceId, { writer: viewer });
    if (statementId) {
      toCheckQuery.andWhere('t.statementId = :statementId', { statementId });
    }
    const toCheck = await toCheckQuery.getMany();
    if (toCheck.length === 0) {
      return [];
    }

    const times = toCheck.map(row => new Date(row.transactionDate).getTime());
    const since = new Date(Math.min(...times) - TRANSFER_DATE_WINDOW_DAYS * DAY_MS);
    const until = new Date(Math.max(...times) + TRANSFER_DATE_WINDOW_DAYS * DAY_MS);
    const pool = await this.unpairedQuery(workspaceId, { writer: viewer })
      .andWhere('t.transactionDate BETWEEN :since AND :until', { since, until })
      .getMany();

    const rejected = await rejectedPairKeys(this.rejections, workspaceId);
    return matchTransferPairs(toCheck, pool, this.lookupRateIn(workspaceId), rejected);
  }

  /** Writes the pairs; see writeTransferPairs. */
  apply(
    pairs: Array<{ outgoing: { id: string }; incoming: { id: string } }>,
    source: TransferPairSource = TransferPairSource.AUTO,
  ): Promise<number> {
    return writeTransferPairs(this.transactionRepository, pairs, source);
  }

  /** `viewer` null (an import, a sync) pairs no private row at all. */
  async detectAndApply(workspaceId: string, statementId?: string, viewer: string | null = null) {
    const pairs = await this.detect(workspaceId, statementId, viewer);
    const paired = pairs.length > 0 ? await this.apply(pairs) : 0;
    if (pairs.length > 0) {
      this.logger.log(
        `Transfer pairing in workspace ${workspaceId}: ${paired}/${pairs.length} pairs written`,
      );
    }
    return { found: pairs.length, paired };
  }

  /**
   * Counterparts the user can pick by hand: opposite direction, another
   * account, up to a week apart, closest amount first. No "exactly one" rule
   * here — this list exists for the cases the matcher refused.
   */
  async candidates(workspaceId: string, transactionId: string): Promise<Transaction[]> {
    const row = await this.findOwned(workspaceId, transactionId);
    const opposite =
      row.transactionType === TransactionType.EXPENSE
        ? TransactionType.INCOME
        : TransactionType.EXPENSE;
    const at = new Date(row.transactionDate).getTime();
    const since = new Date(at - CANDIDATE_WINDOW_DAYS * DAY_MS);
    const until = new Date(at + CANDIDATE_WINDOW_DAYS * DAY_MS);

    const rows = await this.unpairedQuery(workspaceId, {
      includeRejected: true,
      includeLoneMoves: Boolean(row.cryptoAsset),
    })
      .andWhere('t.id != :id', { id: row.id })
      .andWhere('t.transactionType = :opposite', { opposite })
      .andWhere('t.transactionDate BETWEEN :since AND :until', { since, until })
      .getMany();

    const ownKey = accountKey(row);
    const amount = absAmount(row);
    return rows
      .filter(candidate => ownKey === null || accountKey(candidate) !== ownKey)
      .filter(candidate => offerable(row, candidate))
      .sort(
        (a, b) =>
          Math.abs(absAmount(a) - amount) - Math.abs(absAmount(b) - amount) ||
          daysBetween(a.transactionDate, row.transactionDate) -
            daysBetween(b.transactionDate, row.transactionDate),
      )
      .slice(0, CANDIDATE_LIMIT);
  }

  /** Links two rows by hand. Amounts may differ (a fee), directions may not. */
  async link(workspaceId: string, id: string, otherId: string): Promise<string> {
    if (id === otherId) {
      throw new BadRequestException(appError('TRANSACTION_TRANSFER_SAME_LEG'));
    }
    const [a, b] = await Promise.all([
      this.findOwned(workspaceId, id),
      this.findOwned(workspaceId, otherId),
    ]);
    if (a.transactionType === b.transactionType) {
      throw new BadRequestException(appError('TRANSACTION_TRANSFER_SAME_DIRECTION'));
    }
    const repo = this.transactionRepository;
    const joined = await linkToLoneMove(repo, workspaceId, a, b, TransferPairSource.MANUAL);
    if (joined) {
      await forgetRejection(this.rejections, workspaceId, a.id, b.id);
      return joined;
    }
    [a, b].forEach(assertFreeLeg);

    const transferPairId = randomUUID();
    const result = await this.transactionRepository.update(
      // Not split meanwhile either: a split part would leave the rest of the row counted.
      { id: In([a.id, b.id]), workspaceId, transferPairId: IsNull(), splitGroupId: IsNull() },
      { transferPairId, transferPairSource: TransferPairSource.MANUAL },
    );
    if (result.affected !== 2) {
      await this.transactionRepository.update(
        { transferPairId },
        { transferPairId: null, transferPairSource: null },
      );
      throw new ConflictException(appError('TRANSACTION_PAIRED_MEANWHILE'));
    }
    await forgetRejection(this.rejections, workspaceId, a.id, b.id);
    return transferPairId;
  }

  /** Separates both legs and remembers that this pair is wrong, so auto-pairing does not redo it. */
  async unlink(workspaceId: string, id: string): Promise<void> {
    const row = await this.findOwned(workspaceId, id);
    assertUnlinkAllowed(row);
    await unlinkAndRemember(
      this.transactionRepository.manager,
      workspaceId,
      row.transferPairId as string,
    );
  }

  /**
   * Expenses an incoming row may be paying back: either way round in time
   * (an advance is repaid later, a refund follows the charge), closest amount
   * first. Any account qualifies — the employer pays into whichever one.
   */
  async reimbursementCandidates(workspaceId: string, incomeId: string): Promise<Transaction[]> {
    const income = await this.findOwned(workspaceId, incomeId);
    if (income.transactionType !== TransactionType.INCOME) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_NOT_INCOMING'));
    }
    const at = new Date(income.transactionDate).getTime();
    const rows = await this.transactionRepository
      .createQueryBuilder('t')
      .leftJoin('t.statement', 's')
      .where('t.workspaceId = :workspaceId', { workspaceId })
      .andWhere('t.id != :id', { id: income.id })
      .andWhere('t.transactionType = :expense', { expense: TransactionType.EXPENSE })
      .andWhere('t.isDuplicate = false AND t.isPending = false')
      .andWhere('t.splitGroupId IS NULL')
      .andWhere('t.transferPairId IS NULL')
      .andWhere('t.transactionDate BETWEEN :since AND :until', {
        since: new Date(at - REIMBURSEMENT_WINDOW_DAYS * DAY_MS),
        until: new Date(at + REIMBURSEMENT_WINDOW_DAYS * DAY_MS),
      })
      .andWhere('(t.statementId IS NULL OR s.deletedAt IS NULL)')
      .getMany();

    const amount = absAmount(income);
    return rows
      .sort(
        (a, b) =>
          Math.abs(absAmount(a) - amount) - Math.abs(absAmount(b) - amount) ||
          daysBetween(a.transactionDate, income.transactionDate) -
            daysBetween(b.transactionDate, income.transactionDate),
      )
      .slice(0, CANDIDATE_LIMIT);
  }

  /**
   * Records that `incomeId` pays back `expenseId`. When it pays it back in
   * full (same currency, same money) the two rows also become a
   * `reimbursement` pair and drop out of every spend and income aggregate;
   * a partial repayment keeps only the link and both rows still count gross.
   */
  async linkReimbursement(
    workspaceId: string,
    incomeId: string,
    expenseId: string,
  ): Promise<{ full: boolean; transferPairId: string | null }> {
    if (incomeId === expenseId) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_SAME_LEG'));
    }
    const [income, expense] = await Promise.all([
      this.findOwned(workspaceId, incomeId),
      this.findOwned(workspaceId, expenseId),
    ]);
    if (income.transactionType !== TransactionType.INCOME) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_MUST_BE_INCOMING'));
    }
    if (expense.transactionType !== TransactionType.EXPENSE) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_NOT_EXPENSE'));
    }
    [income, expense].forEach(assertFreeLeg);
    if (income.reimbursementOfId) {
      throw new ConflictException(appError('TRANSACTION_ALREADY_REIMBURSES'));
    }

    const sameCurrency =
      (income.currency || '').trim().toUpperCase() ===
      (expense.currency || '').trim().toUpperCase();
    const full = sameCurrency && Math.abs(absAmount(income) - absAmount(expense)) < 0.005;

    let transferPairId: string | null = null;
    if (full) {
      transferPairId = randomUUID();
      const result = await this.transactionRepository.update(
        {
          id: In([income.id, expense.id]),
          workspaceId,
          transferPairId: IsNull(),
          splitGroupId: IsNull(),
        },
        {
          transferPairId,
          transferPairSource: TransferPairSource.MANUAL,
          transferPairKind: TransferPairKind.REIMBURSEMENT,
        },
      );
      if (result.affected !== 2) {
        await this.transactionRepository.update(
          { transferPairId },
          { transferPairId: null, transferPairSource: null, transferPairKind: null },
        );
        throw new ConflictException(appError('TRANSACTION_PAIRED_MEANWHILE'));
      }
    }
    await this.transactionRepository.update(
      { id: income.id, workspaceId },
      { reimbursementOfId: expense.id },
    );
    return { full, transferPairId };
  }

  async unlinkReimbursement(workspaceId: string, incomeId: string): Promise<void> {
    const income = await this.findOwned(workspaceId, incomeId);
    if (!income.reimbursementOfId) {
      throw new BadRequestException(appError('TRANSACTION_NOT_REIMBURSEMENT'));
    }
    if (income.transferPairId && income.transferPairKind === TransferPairKind.REIMBURSEMENT) {
      await this.transactionRepository.update(
        { workspaceId, transferPairId: income.transferPairId },
        { transferPairId: null, transferPairSource: null, transferPairKind: null },
      );
    }
    await this.transactionRepository.update(
      { id: income.id, workspaceId },
      { reimbursementOfId: null },
    );
  }

  async findOwned(workspaceId: string, id: string): Promise<Transaction> {
    const row = await this.transactionRepository.findOne({
      where: { id, workspaceId },
      relations: {
        statement: true,
      },
    });
    if (!row) {
      throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    }
    return row;
  }
}
