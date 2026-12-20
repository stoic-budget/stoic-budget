import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { flowAmountOf } from '../../../common/utils/counted-transactions.util';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../../common/utils/transaction-privacy.util';
import {
  Transaction,
  TransactionType,
  TransferPairKind,
  TransferPairSource,
} from '../../../entities/transaction.entity';
import { AuditService } from '../../audit/audit.service';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { OwedToMeService } from '../../owed-to-me/owed-to-me.service';
import { repaidByExpense } from '../../owed-to-me/repaid';
import {
  categoryForRepayment,
  putBackCategoryOnUnlink,
  setCategoryByLink,
} from './reimbursement-category';
import { assertFreeLeg } from './transfer-pair-writer';
import { absAmount, daysBetween } from './transfer-pairing.matcher';

/** Expense reports get paid back weeks later. */
const REIMBURSEMENT_WINDOW_DAYS = 45;
const CANDIDATE_LIMIT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A row the picker offers, and whether it is an expense someone still owes for. */
export type ReimbursementCandidate = Transaction & { owed: boolean };

/**
 * Money paid back for an expense (`reimbursement_of_id`). A part paid back
 * takes spending off the expense's category, as a refund does (`refundSql`);
 * the whole of it, in the expense's currency, also pairs the two rows, which
 * then leave every total. Never more than the expense cost.
 */
@Injectable()
export class ReimbursementService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    private readonly dataSource: DataSource,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly owedToMe: OwedToMeService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Expenses an incoming row may be paying back. First the ones someone still
   * owes for, whatever their amount or date, the oldest first; then the nearest
   * in amount within the window either way round in time (an advance is repaid
   * later, a refund follows the charge). Any account qualifies. Another
   * member's private expense is never offered, nor matched.
   */
  async candidates(
    workspaceId: string,
    incomeId: string,
    viewerMemberId: string | null,
  ): Promise<ReimbursementCandidate[]> {
    const income = await this.findOwned(this.transactions.manager, workspaceId, incomeId);
    if (income.transactionType !== TransactionType.INCOME) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_NOT_INCOMING'));
    }
    const owedIds = await this.owedToMe.openExpenseIds(workspaceId, viewerMemberId);
    const owed = owedIds.length
      ? await this.offerable(workspaceId, income.id, viewerMemberId)
          .andWhere('t.id IN (:...owedIds)', { owedIds })
          .orderBy('t.transactionDate', 'ASC')
          .addOrderBy('t.createdAt', 'ASC')
          .take(CANDIDATE_LIMIT)
          .getMany()
      : [];
    const at = new Date(income.transactionDate).getTime();
    const near = await this.offerable(workspaceId, income.id, viewerMemberId)
      .andWhere('t.transactionDate BETWEEN :since AND :until', {
        since: new Date(at - REIMBURSEMENT_WINDOW_DAYS * DAY_MS),
        until: new Date(at + REIMBURSEMENT_WINDOW_DAYS * DAY_MS),
      })
      .getMany();
    const shown = new Set(owed.map(row => row.id));
    const amount = absAmount(income);
    const nearest = near
      .filter(row => !shown.has(row.id))
      .sort(
        (a, b) =>
          Math.abs(absAmount(a) - amount) - Math.abs(absAmount(b) - amount) ||
          daysBetween(a.transactionDate, income.transactionDate) -
            daysBetween(b.transactionDate, income.transactionDate),
      )
      .slice(0, CANDIDATE_LIMIT);
    return [
      ...owed.map(row => Object.assign(row, { owed: true })),
      ...nearest.map(row => Object.assign(row, { owed: false })),
    ];
  }

  /**
   * Records that `incomeId` pays back `expenseId`: filed under the expense's
   * category (see `categoryForRepayment`) and, when it pays back the whole of it
   * in the same currency, paired with it. Refused when the repayments would add
   * up to more than the expense cost (another currency at its day's rate; one
   * with no rate is not held against it).
   */
  async link(
    workspaceId: string,
    incomeId: string,
    expenseId: string,
    actorId: string | null,
  ): Promise<{ full: boolean; transferPairId: string | null }> {
    if (incomeId === expenseId) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_SAME_LEG'));
    }
    // The day rates first, with nothing locked: a day no one asked for yet goes to the
    // provider over the network, and stays stored for the check under the locks below.
    const unlocked = this.dataSource.manager;
    const [incomeNow, expenseNow] = await Promise.all([
      this.findOwned(unlocked, workspaceId, incomeId),
      this.findOwned(unlocked, workspaceId, expenseId),
    ]);
    await this.repaidWith(unlocked, workspaceId, incomeNow, expenseNow);
    return this.dataSource.transaction(async manager => {
      // Both rows held until the link is written: two repayments linked at once
      // are each counted against the cost with the other one in.
      await manager.query(
        'SELECT id FROM transactions WHERE workspace_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
        [workspaceId, [incomeId, expenseId]],
      );
      const [income, expense] = await Promise.all([
        this.findOwned(manager, workspaceId, incomeId),
        this.findOwned(manager, workspaceId, expenseId),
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
      await this.assertWithinCost(manager, workspaceId, income, expense);

      const sameCurrency =
        (income.currency || '').trim().toUpperCase() ===
        (expense.currency || '').trim().toUpperCase();
      const full = sameCurrency && Math.abs(absAmount(income) - absAmount(expense)) < 0.005;
      const transferPairId = full ? randomUUID() : null;
      const rows = manager.getRepository(Transaction);
      if (transferPairId) {
        const paired = await rows.update(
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
        if (paired.affected !== 2) {
          throw new ConflictException(appError('TRANSACTION_PAIRED_MEANWHILE'));
        }
      }
      await rows.update({ id: income.id, workspaceId }, { reimbursementOfId: expense.id });
      const filed = await categoryForRepayment(manager, income, expense);
      if (filed) {
        await setCategoryByLink(manager, this.audit, income, expense.id, filed.categoryId, actorId);
      }
      return { full, transferPairId };
    });
  }

  /** Undoes `link`: the pair (when it paid back the whole) and the category it set. */
  async unlink(workspaceId: string, incomeId: string, actorId: string | null): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const income = await this.findOwned(manager, workspaceId, incomeId);
      if (!income.reimbursementOfId) {
        throw new BadRequestException(appError('TRANSACTION_NOT_REIMBURSEMENT'));
      }
      const rows = manager.getRepository(Transaction);
      if (income.transferPairId && income.transferPairKind === TransferPairKind.REIMBURSEMENT) {
        await rows.update(
          { workspaceId, transferPairId: income.transferPairId },
          { transferPairId: null, transferPairSource: null, transferPairKind: null },
        );
      }
      await putBackCategoryOnUnlink(manager, this.audit, income, actorId);
      await rows.update({ id: income.id, workspaceId }, { reimbursementOfId: null });
    });
  }

  /** What the expense would have back with this repayment linked, at day rates. */
  private async repaidWith(
    manager: EntityManager,
    workspaceId: string,
    income: Transaction,
    expense: Transaction,
  ) {
    return (
      await repaidByExpense(
        manager,
        this.exchangeRates,
        workspaceId,
        new Map([[expense.id, expense.currency]]),
        { repaymentId: income.id, expenseId: expense.id },
      )
    ).get(expense.id);
  }

  private async assertWithinCost(
    manager: EntityManager,
    workspaceId: string,
    income: Transaction,
    expense: Transaction,
  ): Promise<void> {
    const repaid = await this.repaidWith(manager, workspaceId, income, expense);
    // A repayment with no rate is left out of `amount`, not let through with the rest.
    if (repaid && repaid.amount > flowAmountOf(expense) + 0.005) {
      throw new ConflictException(appError('TRANSACTION_REIMBURSEMENT_OVER_COST'));
    }
  }

  /** Expenses that may be paid back: free to link, and readable by the viewer. */
  private offerable(workspaceId: string, incomeId: string, viewerMemberId: string | null) {
    return this.transactions
      .createQueryBuilder('t')
      .leftJoin('t.statement', 's')
      .where('t.workspaceId = :workspaceId', { workspaceId })
      .andWhere('t.id != :id', { id: incomeId })
      .andWhere('t.transactionType = :expense', { expense: TransactionType.EXPENSE })
      .andWhere('t.isDuplicate = false AND t.isPending = false')
      .andWhere('t.splitGroupId IS NULL')
      .andWhere('t.transferPairId IS NULL')
      .andWhere('(t.statementId IS NULL OR s.deletedAt IS NULL)')
      .andWhere(readablePrivateSql('t'))
      .setParameter(PRIVACY_VIEWER_PARAM, viewerMemberId);
  }

  private async findOwned(
    manager: EntityManager,
    workspaceId: string,
    id: string,
  ): Promise<Transaction> {
    const row = await manager.getRepository(Transaction).findOne({ where: { id, workspaceId } });
    if (!row) throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    return row;
  }
}
