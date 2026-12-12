import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import { clockDate } from '../../common/utils/workspace-clock.util';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { UNCATEGORIZED_CATEGORY_NAME } from '../categories/uncategorized-category';
import { countedTransactions } from './helpers/report-query.util';
import { toDateKey } from './helpers/report-values.util';
import { watchLeftOut } from './helpers/unrated-rows';
import type { StatementsSummaryResponse } from './interfaces/statements-summary.interface';
import { TemplateReportRowsLoader } from './template-report-rows.loader';

/** Income, expense and their top categories and counterparties over the last `days`. */
@Injectable()
export class StatementsSummaryReport {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly rowsLoader: TemplateReportRowsLoader,
  ) {}

  async getStatementsSummary(
    workspaceId: string,
    days = 30,
    viewerMemberId: string | null = null,
  ): Promise<StatementsSummaryResponse> {
    const safeDays = Number.isFinite(days) && days > 0 ? Math.min(days, 3650) : 30;
    const since = await clockDate(this.transactionRepository, workspaceId);
    since.setDate(since.getDate() - safeDays);

    const transactions = await countedTransactions(this.transactionRepository, workspaceId)
      .leftJoinAndSelect('transaction.category', 'category')
      .andWhere('transaction.transactionDate >= :since', { since })
      .orderBy('transaction.updatedAt', 'DESC')
      // Every row of the period: a cap on the most recently changed ones understated the totals (#598).
      .getMany();
    redactPrivateRows(transactions, viewerMemberId);
    const leftOut = watchLeftOut(transactions);
    const money = await this.rowsLoader.toWorkspaceCurrency(workspaceId, transactions, {
      netRefunds: true,
    });

    const totals = { income: 0, expense: 0, net: 0, rows: transactions.length };
    const timeseriesMap = new Map<string, { income: number; expense: number }>();
    const categoryMap = new Map<string, { amount: number; rows: number }>();
    const counterpartyMap = new Map<string, { amount: number; rows: number }>();

    const recent = transactions
      .slice(0, 50)
      .map(t => {
        const amount = Number(t.amount || 0);
        const abs = Math.abs(amount);
        // A netted refund is a negative expense: money that came in.
        const signedAmount = t.transactionType === TransactionType.INCOME ? abs : -amount;
        return {
          id: t.id,
          amount: leftOut(money.missingRates, t) ? null : signedAmount,
          category: t.category?.name || null,
          counterparty: t.counterpartyName || null,
          updatedAt: (t.updatedAt || t.createdAt).toISOString(),
        };
      })
      .slice(0, 20);

    // What holds a row with no rate has no sum: `side:date` and `side:name`.
    const unratedSums = new Set<string>();
    transactions.forEach(t => {
      const unratedRow = leftOut(money.missingRates, t);
      const amount = Number(t.amount || 0);
      const abs = Math.abs(amount);
      const dateKey = toDateKey(t.transactionDate);
      const ts = timeseriesMap.get(dateKey) || { income: 0, expense: 0 };

      if (t.transactionType === TransactionType.INCOME) {
        ts.income += abs;
        const counterparty = (t.counterpartyName || 'Без названия').trim() || 'Без названия';
        const existing = counterpartyMap.get(counterparty) || { amount: 0, rows: 0 };
        counterpartyMap.set(counterparty, {
          amount: existing.amount + abs,
          rows: existing.rows + 1,
        });
        totals.income += abs;
        if (unratedRow) unratedSums.add(`income:${dateKey}`).add(`payer:${counterparty}`);
      } else {
        // Signed: a netted refund takes spending off.
        ts.expense += amount;
        const category =
          (t.category?.name || UNCATEGORIZED_CATEGORY_NAME).trim() || UNCATEGORIZED_CATEGORY_NAME;
        const existing = categoryMap.get(category) || { amount: 0, rows: 0 };
        categoryMap.set(category, { amount: existing.amount + amount, rows: existing.rows + 1 });
        totals.expense += amount;
        if (unratedRow) unratedSums.add(`expense:${dateKey}`).add(`category:${category}`);
      }

      timeseriesMap.set(dateKey, ts);
    });

    // Converted amounts add up with float tails: every figure is to the cent.
    totals.income = roundToScale(totals.income);
    totals.expense = roundToScale(totals.expense);
    totals.net = roundToScale(totals.income - totals.expense);

    const sumOf = (key: string, value: number) =>
      unratedSums.has(key) ? null : roundToScale(value);
    const timeseries = Array.from(timeseriesMap.entries())
      .map(([date, values]) => ({
        date,
        income: sumOf(`income:${date}`, values.income),
        expense: sumOf(`expense:${date}`, values.expense),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // An unknown amount may be the largest: it leads the ranking, so the cut never drops it.
    const ranked = (side: string, shares: Map<string, { amount: number; rows: number }>) =>
      Array.from(shares.entries())
        .map(([name, data]) => ({
          name,
          amount: sumOf(`${side}:${name}`, data.amount),
          rows: data.rows,
        }))
        .sort((a, b) => (b.amount ?? Number.MAX_VALUE) - (a.amount ?? Number.MAX_VALUE))
        .slice(0, 10);
    const categories = ranked('category', categoryMap);
    const counterparties = ranked('payer', counterpartyMap);

    // No rate, no total: a dash for the three money totals, the row count stays.
    const unrated = money.missingRates.length > 0;
    const shown = {
      ...totals,
      income: unrated ? null : totals.income,
      expense: unrated ? null : totals.expense,
      net: unrated ? null : totals.net,
    };
    return { ...money, totals: shown, timeseries, categories, counterparties, recent };
  }
}
