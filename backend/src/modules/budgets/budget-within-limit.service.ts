import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  flowsSql,
  netFlowAmountSql,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { roundConvertedRow } from '../../common/utils/money.util';
import { Budget, BudgetRolloverMode } from '../../entities/budget.entity';
import { Category } from '../../entities/category.entity';
import { Transaction } from '../../entities/transaction.entity';
import { limitAt } from './budget-limit-history';
import { clampToWindow, localDay, overlapsWindow, parseDateOnly } from './budget-period.util';
import { carryAfter, resolveAvailable } from './budget-rollover.util';
import {
  allocateWithinLimit,
  type WithinLimitAmount,
  type WithinLimitBudget,
  type WithinLimitRow,
} from './budget-within-limit.util';
import { BudgetsService } from './budgets.service';

/** The dashboard's "budgeted" share: which spending fell within a budget's limit. */
@Injectable()
export class BudgetWithinLimitService {
  constructor(
    @InjectRepository(Budget)
    private readonly budgetRepository: Repository<Budget>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly budgets: BudgetsService,
    @Optional()
    @InjectRepository(Category)
    private readonly categoryRepository?: Repository<Category>,
  ) {}

  /**
   * The expense rows between two days that fell within a budget's limit (the part of each one a
   * budget still had room for), in each row's own currency: the "budgeted" share of the
   * dashboard's daily spending. Room left from before `since` in a running period counts.
   */
  async withinLimitSpending(
    workspaceId: string,
    since: Date,
    endDate: Date,
  ): Promise<WithinLimitAmount[]> {
    const from = parseDateOnly(since);
    const to = parseDateOnly(endDate);
    const budgets = (await this.budgetRepository.find({ where: { workspaceId } })).filter(budget =>
      overlapsWindow({ start: from, end: to }, budget),
    );
    if (budgets.length === 0) {
      return [];
    }

    const dayBefore = new Date(from.getFullYear(), from.getMonth(), from.getDate() - 1);
    const planned = await Promise.all(
      budgets.map(async budget => {
        const categoryIds = await this.budgets.categoryIdsFor(workspaceId, budget.categoryId);
        const ranges: Array<{ start: Date; end: Date }> = [];
        let range = await this.budgets.periodRange(budget, from);
        while (range.start.getTime() <= to.getTime()) {
          ranges.push(range);
          range = await this.budgets.periodRange(
            budget,
            new Date(range.end.getFullYear(), range.end.getMonth(), range.end.getDate() + 1),
          );
        }
        // The history before the last period, read once and carried forward period by period.
        const history =
          budget.rolloverMode &&
          budget.rolloverMode !== BudgetRolloverMode.NONE &&
          ranges.length > 0
            ? await this.budgets.previousPeriodsSpent(
                budget,
                categoryIds,
                ranges[ranges.length - 1].start,
              )
            : [];
        // Null once a settled period had a row with no rate: nothing after it can be told.
        let carried: number | null = 0;
        const unratedPast = new Set<string>();
        let settled = 0;
        const periods: WithinLimitBudget['periods'] = [];
        for (const current of ranges) {
          while (settled < history.length && history[settled].end < current.start) {
            const past = history[settled++];
            for (const item of past.unrated ? (past.missing ?? []) : []) {
              unratedPast.add(item.currency);
            }
            carried =
              carried === null || past.unrated
                ? null
                : carryAfter(budget.rolloverMode, carried, past);
          }
          const period = clampToWindow(current, budget);
          if (period) {
            // Each period at the limit it had: a raise today leaves last month's overspend over.
            const available =
              carried === null
                ? null
                : resolveAvailable(
                    limitAt(budget, current.end),
                    budget.rolloverMode,
                    [],
                    carried,
                    budget.currency,
                  ).availableAmount;
            const before =
              period.start.getTime() < from.getTime()
                ? await this.budgets.computeSpending(budget, categoryIds, period.start, dayBefore)
                : { spent: 0, missing: [] };
            // Unknown room stays in the list: its rows have no figure, rather than none within it.
            const remaining =
              available === null || before.spent === null ? null : available - before.spent;
            periods.push({
              start: localDay(period.start),
              end: localDay(period.end),
              remaining,
              ...(remaining === null
                ? {
                    missing: [
                      budget.currency,
                      ...unratedPast,
                      ...before.missing.map(item => item.currency),
                    ],
                  }
                : {}),
            });
          }
        }
        return {
          budget,
          entry: { id: budget.id, categoryId: budget.categoryId, categoryIds, periods },
        };
      }),
    );

    const categoryIds = [...new Set(planned.flatMap(({ entry }) => entry.categoryIds))];
    const [rows, categories] = await Promise.all([
      this.transactionRepository
        .createQueryBuilder('t')
        .select('t.id', 'id')
        .addSelect("TO_CHAR(t.transaction_date, 'YYYY-MM-DD')", 'date')
        .addSelect('t.category_id', 'categoryId')
        .addSelect('t.currency', 'currency')
        .addSelect(netFlowAmountSql('t'), 'amount')
        .where('t.workspace_id = :workspaceId', { workspaceId })
        .andWhere('t.category_id IN (:...categoryIds)', { categoryIds })
        .andWhere(spendingSideSql('t'))
        .andWhere('t.transaction_date >= :start', { start: from })
        .andWhere('t.transaction_date <= :end', { end: to })
        .andWhere('t.is_duplicate = false')
        .andWhere('t.transfer_pair_id IS NULL')
        .andWhere(flowsSql('t'))
        .orderBy('t.transaction_date', 'ASC')
        .addOrderBy('t.id', 'ASC')
        .getRawMany<{
          id: string;
          date: string;
          categoryId: string;
          currency: string | null;
          amount: string;
        }>(),
      this.categoryRepository
        ? this.categoryRepository.find({
            where: { workspaceId },
            select: { id: true, parentId: true },
          })
        : Promise.resolve([] as Category[]),
    ]);

    const rates = new Map<string, Promise<number | null>>();
    const rate = (fromCurrency: string, toCurrency: string, day: string) => {
      const key = `${fromCurrency}>${toCurrency}@${day}`;
      if (!rates.has(key)) {
        rates.set(
          key,
          this.budgets.rateOrNull(fromCurrency, toCurrency, parseDateOnly(day), workspaceId),
        );
      }
      return rates.get(key) as Promise<number | null>;
    };
    const withinRows: WithinLimitRow[] = await Promise.all(
      rows.map(async row => {
        const amount = Number.parseFloat(row.amount);
        const inBudgetCurrency = new Map<string, number | null>();
        const missing = new Set<string>();
        for (const { budget } of planned) {
          const currency = (row.currency || budget.currency).toUpperCase();
          const factor = await rate(currency, budget.currency.toUpperCase(), row.date);
          if (factor === null) {
            missing.add(currency).add(budget.currency.toUpperCase());
          }
          inBudgetCurrency.set(
            budget.id,
            factor === null
              ? null
              : roundConvertedRow(amount * factor, budget.currency.toUpperCase()),
          );
        }
        return {
          transactionId: row.id,
          date: row.date,
          categoryId: row.categoryId,
          currency: row.currency || '',
          amount,
          inBudgetCurrency,
          missing: [...missing],
        };
      }),
    );

    return allocateWithinLimit(
      planned.map(({ entry }) => entry),
      withinRows,
      new Map(categories.map(category => [category.id, category.parentId ?? null])),
    );
  }
}
