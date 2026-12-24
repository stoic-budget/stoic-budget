import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  countedSql,
  flowAmountSql,
  flowsSql,
  incomeSideSql,
  netFlowAmountSql,
  notAdjustmentSql,
  spendingSideSql,
} from '../../../common/utils/counted-transactions.util';
import { applyOwnerFilter } from '../../../common/utils/transaction-owner.util';
import type { TransactionTotals } from '../../../contracts';
import { Transaction } from '../../../entities/transaction.entity';
import { applyListFilters, type TransactionListFilters } from '../transaction-list-filters';

/**
 * What a filter, or a few ticked rows, add up to. The rows are the ones the
 * list shows (its own filters, no other member's private rows); the sums count
 * like every income and spending figure (`flowsSql`, no moves between own
 * accounts), per currency and never converted.
 */
@Injectable()
export class TransactionTotalsService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  async totals(
    workspaceId: string,
    filters: TransactionListFilters,
    viewerMemberId: string | null,
    idsParam?: string,
  ): Promise<TransactionTotals> {
    // The request's schema has already limited it to 500 ids.
    const ids = idsParam ? [...new Set(idsParam.split(','))] : undefined;

    const query = this.transactionRepository
      .createQueryBuilder('transaction')
      .leftJoin('transaction.statement', 'statement')
      .leftJoin('transaction.payee', 'payee')
      .where('transaction.workspaceId = :workspaceId', { workspaceId })
      .andWhere('(transaction.statementId IS NULL OR statement.deletedAt IS NULL)');
    applyOwnerFilter(query, 'transaction', filters.owner ?? { kind: 'all' });
    applyListFilters(query, filters, viewerMemberId);
    if (ids) {
      query.andWhere('transaction.id IN (:...totalsIds)', { totalsIds: ids });
    }

    const counted = `(${flowsSql('transaction')} AND transaction.transfer_pair_id IS NULL)`;
    const raw = await query
      .select('transaction.currency', 'currency')
      .addSelect('COUNT(*)::int', 'rows')
      .addSelect(
        `COALESCE(SUM(${netFlowAmountSql('transaction')}) FILTER (WHERE ${counted} AND ${spendingSideSql('transaction')}), 0)`,
        'spending',
      )
      .addSelect(
        `COALESCE(SUM(${flowAmountSql('transaction')}) FILTER (WHERE ${counted} AND ${incomeSideSql('transaction')}), 0)`,
        'income',
      )
      // A balance adjustment is paired with itself, yet it is no transfer.
      .addSelect(
        `COUNT(*) FILTER (WHERE transaction.transfer_pair_id IS NOT NULL AND ${notAdjustmentSql('transaction', 'transfer_pair_kind')})::int`,
        'transfers',
      )
      .addSelect('COUNT(*) FILTER (WHERE transaction.is_verified = false)::int', 'unconfirmed')
      .addSelect(
        'COUNT(*) FILTER (WHERE transaction.excluded_from_budgets = true)::int',
        'excluded',
      )
      .addSelect(
        `COALESCE(SUM(${flowAmountSql('transaction')}) FILTER (WHERE transaction.moved_to_own_account = true AND transaction.transaction_type = 'expense' AND transaction.excluded_from_budgets = true AND ${countedSql('transaction')} AND transaction.transfer_pair_id IS NULL), 0)`,
        'movedToOwn',
      )
      .groupBy('transaction.currency')
      .getRawMany<{
        currency: string | null;
        rows: number;
        spending: string;
        income: string;
        transfers: number;
        unconfirmed: number;
        excluded: number;
        movedToOwn: string;
      }>();

    const sum = (pick: (row: (typeof raw)[number]) => number): number =>
      raw.reduce((total, row) => total + Number(pick(row)), 0);
    return {
      rows: sum(row => row.rows),
      transfers: sum(row => row.transfers),
      unconfirmed: sum(row => row.unconfirmed),
      excluded: sum(row => row.excluded),
      movedToOwn: raw
        .filter(row => Number(row.movedToOwn) !== 0)
        .map(row => ({
          currency: (row.currency ?? '').toUpperCase(),
          amount: Number(row.movedToOwn),
        })),
      currencies: raw
        .filter(row => Number(row.spending) !== 0 || Number(row.income) !== 0)
        .map(row => ({
          currency: (row.currency ?? '').toUpperCase(),
          spending: Number(row.spending),
          income: Number(row.income),
        })),
    };
  }
}
