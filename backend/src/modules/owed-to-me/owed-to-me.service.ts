import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { roundToCurrency } from '../../common/utils/money.util';
import type { OwedForTransaction, OwedToMeList } from '../../contracts';
import { OwedAmount } from '../../entities/owed-amount.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { groupByPerson, type OwedRow, toOwedItem } from './owed-items';

const OWED_SQL = `
  SELECT o.transaction_id, o.person_name, o.amount, o.written_off_at,
         t.transaction_date, t.counterparty_name, t.currency,
         COALESCE((
           SELECT SUM(r.credit) FROM transactions r
            WHERE r.workspace_id = o.workspace_id
              AND r.reimbursement_of_id = t.id
              AND upper(trim(r.currency)) = upper(trim(t.currency))
         ), 0) AS repaid
    FROM owed_amounts o
    JOIN transactions t ON t.id = o.transaction_id AND t.workspace_id = o.workspace_id
   WHERE o.workspace_id = $1
     AND (t.is_private = false OR t.owner_member_id = $2::uuid)`;

/**
 * "People who owe me": an expense marked as paid for someone, and what of it is
 * still open. v1 changes no totals: spending stays as the rows say.
 */
@Injectable()
export class OwedToMeService {
  constructor(
    @InjectRepository(OwedAmount) private readonly owed: Repository<OwedAmount>,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    private readonly dataSource: DataSource,
  ) {}

  async list(
    workspaceId: string,
    viewerMemberId: string | null,
    now = new Date(),
  ): Promise<OwedToMeList> {
    const rows: OwedRow[] = await this.dataSource.query(
      `${OWED_SQL} AND o.written_off_at IS NULL ORDER BY t.transaction_date, o.created_at`,
      [workspaceId, viewerMemberId],
    );
    const open = rows.map(row => toOwedItem(row, now)).filter(item => item.open > 0);
    return { people: groupByPerson(open) };
  }

  async forTransaction(
    workspaceId: string,
    transactionId: string,
    viewerMemberId: string | null,
    now = new Date(),
  ): Promise<OwedForTransaction> {
    const rows: OwedRow[] = await this.dataSource.query(`${OWED_SQL} AND o.transaction_id = $3`, [
      workspaceId,
      viewerMemberId,
      transactionId,
    ]);
    return { owed: rows[0] ? toOwedItem(rows[0], now) : null };
  }

  /** Marks the expense as paid for `person`; the amount is held to what the expense cost. */
  async set(workspaceId: string, transactionId: string, person: string, amount: number) {
    const expense = await this.transactions.findOne({ where: { id: transactionId, workspaceId } });
    if (!expense) throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    if (expense.transactionType !== TransactionType.EXPENSE) {
      throw new BadRequestException(appError('TRANSACTION_REIMBURSEMENT_NOT_EXPENSE'));
    }
    const cost = Number(expense.debit ?? 0);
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
