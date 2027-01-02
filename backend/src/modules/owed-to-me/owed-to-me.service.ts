import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { roundToCurrency } from '../../common/utils/money.util';
import type { OwedForTransaction, OwedToMeList } from '../../contracts';
import { OwedAmount } from '../../entities/owed-amount.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { groupByPerson, heldAmount, type OwedRow, toOwedItem } from './owed-items';
import { repaidByExpense } from './repaid';

const OWED_SQL = `
  SELECT o.transaction_id, o.person_name, o.amount, o.written_off_at,
         t.transaction_date, t.counterparty_name, t.currency, t.transaction_type,
         -- A split keeps the debt on its first part: the expense costs all its parts.
         COALESCE((SELECT SUM(part.debit) FROM transactions part
                    WHERE part.workspace_id = t.workspace_id
                      AND part.split_group_id = t.split_group_id), t.debit) AS debit
    FROM owed_amounts o
    JOIN transactions t ON t.id = o.transaction_id AND t.workspace_id = o.workspace_id
   WHERE o.workspace_id = $1
     AND (t.is_private = false OR t.owner_member_id = $2::uuid)`;

/**
 * An expense that counts nowhere (a suspected duplicate, or on a statement in the
 * trash) owes nothing in the list: no repayment can be linked to it. A row that
 * counts in its place keeps the debt listed: followed along `duplicate_of_id`
 * (the original of a copy, or the copy standing in for a trashed original) as
 * `countingFor` does, a few steps at most. When that row carries a mark of its
 * own, the debt is listed there only, not twice. The mark stays, and comes back
 * with the row.
 */
const COUNTED = (row: string) => `${row}.is_duplicate = false
       AND NOT EXISTS (SELECT 1 FROM statements trashed
                        WHERE trashed.id = ${row}.statement_id AND trashed.deleted_at IS NOT NULL)`;
const COUNTED_EXPENSE_SQL = `
     AND ((${COUNTED('t')})
          OR EXISTS (
            WITH RECURSIVE chain(id, hops) AS (
              SELECT t.duplicate_of_id, 1
              UNION ALL
              SELECT link.duplicate_of_id, chain.hops + 1
                FROM chain JOIN transactions link
                  ON link.id = chain.id AND link.workspace_id = t.workspace_id
               WHERE chain.hops < 5 AND NOT (${COUNTED('link')}))
            SELECT 1 FROM chain JOIN transactions stand_in
                ON stand_in.id = chain.id AND stand_in.workspace_id = t.workspace_id
             WHERE ${COUNTED('stand_in')}
               AND NOT EXISTS (SELECT 1 FROM owed_amounts own
                                WHERE own.workspace_id = t.workspace_id
                                  AND own.transaction_id = stand_in.id)))`;

/**
 * "People who owe me": an expense marked as paid for someone, and what of it is
 * still open after the repayments linked to it (`repaidByExpense`: another
 * currency at its day's rate). The money itself is counted where the rows are:
 * a linked repayment takes spending off its expense.
 */
@Injectable()
export class OwedToMeService {
  constructor(
    @InjectRepository(OwedAmount) private readonly owed: Repository<OwedAmount>,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    private readonly dataSource: DataSource,
    private readonly exchangeRates: ExchangeRatesService,
  ) {}

  async list(
    workspaceId: string,
    viewerMemberId: string | null,
    now = new Date(),
  ): Promise<OwedToMeList> {
    return { people: groupByPerson(await this.openItems(workspaceId, viewerMemberId, now)) };
  }

  /** The expenses the viewer can see with something still owed on them, the oldest first. */
  async openExpenseIds(workspaceId: string, viewerMemberId: string | null): Promise<string[]> {
    return (await this.openItems(workspaceId, viewerMemberId)).map(item => item.transactionId);
  }

  async forTransaction(
    workspaceId: string,
    transactionId: string,
    viewerMemberId: string | null,
    now = new Date(),
  ): Promise<OwedForTransaction> {
    const rows = await this.withRepaid(
      workspaceId,
      await this.dataSource.query(`${OWED_SQL} AND o.transaction_id = $3`, [
        workspaceId,
        viewerMemberId,
        transactionId,
      ]),
    );
    // An expense lowered to nothing, or turned into income, has nothing owed on it.
    return { owed: rows[0] && heldAmount(rows[0]) > 0 ? toOwedItem(rows[0], now) : null };
  }

  private async openItems(workspaceId: string, viewerMemberId: string | null, now = new Date()) {
    const rows = await this.withRepaid(
      workspaceId,
      await this.dataSource.query(
        `${OWED_SQL}${COUNTED_EXPENSE_SQL} AND o.written_off_at IS NULL ORDER BY t.transaction_date, o.created_at`,
        [workspaceId, viewerMemberId],
      ),
    );
    return rows.map(row => toOwedItem(row, now)).filter(item => item.open > 0);
  }

  private async withRepaid(
    workspaceId: string,
    rows: Array<Omit<OwedRow, 'repaid'>>,
  ): Promise<OwedRow[]> {
    const repaid = await repaidByExpense(
      this.dataSource.manager,
      this.exchangeRates,
      workspaceId,
      new Map(rows.map(row => [row.transaction_id, row.currency])),
      undefined,
      true,
    );
    return rows.map(row => ({
      ...row,
      repaid: String(repaid.get(row.transaction_id)?.amount ?? 0),
    }));
  }

  /** Marks the expense as paid for `person`; the amount is held to what the expense cost. */
  async set(workspaceId: string, transactionId: string, person: string, amount: number) {
    const expense = await this.transactions.findOne({ where: { id: transactionId, workspaceId } });
    if (!expense) throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    if (expense.transactionType !== TransactionType.EXPENSE) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_NOT_EXPENSE'));
    }
    const cost = expense.splitGroupId
      ? await this.splitLeft(workspaceId, expense.splitGroupId, transactionId)
      : Number(expense.debit ?? 0);
    // The split's other parts already hold all it cost: nothing is left to owe here.
    if (expense.splitGroupId && cost <= 0 && Number(expense.debit ?? 0) > 0) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_OVER_COST'));
    }
    const asked = Math.min(roundToCurrency(amount, expense.currency), cost);
    // A free expense has nothing to be owed for.
    if (asked <= 0)
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_NOT_EXPENSE'));
    await this.owed.upsert(
      {
        workspaceId,
        transactionId,
        personName: person.trim(),
        amount: asked,
        writtenOffAt: null,
      },
      ['transactionId'],
    );
  }

  /**
   * What a split leaves to be owed on one of its parts: all its parts cost (as
   * the list reads it, OWED_SQL), less what its other parts are already owed.
   */
  private async splitLeft(workspaceId: string, group: string, transactionId: string) {
    const row = await this.transactions
      .createQueryBuilder('part')
      .select('COALESCE(SUM(part.debit), 0)', 'cost')
      .addSelect(
        `COALESCE((SELECT SUM(o.amount) FROM owed_amounts o JOIN transactions p ON p.id = o.transaction_id
           WHERE o.workspace_id = :workspaceId AND p.workspace_id = :workspaceId
             AND p.split_group_id = :group AND o.transaction_id <> :transactionId), 0)`,
        'held',
      )
      .where('part.workspaceId = :workspaceId', { workspaceId })
      .andWhere('part.splitGroupId = :group', { group })
      .setParameter('transactionId', transactionId)
      .getRawOne<{ cost: string; held: string }>();
    return Number(row?.cost ?? 0) - Number(row?.held ?? 0);
  }

  async clear(workspaceId: string, transactionId: string): Promise<void> {
    await this.owed.delete({ workspaceId, transactionId });
  }

  async writeOff(workspaceId: string, transactionId: string): Promise<void> {
    const result = await this.owed.update(
      { workspaceId, transactionId },
      { writtenOffAt: new Date() },
    );
    if (!result.affected) throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
  }
}
