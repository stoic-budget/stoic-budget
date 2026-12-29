import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { joinPaidBack, payeeRowOf } from '../../common/utils/repayment-payee.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { AuditService } from '../audit/audit.service';
import { UNCATEGORIZED_CATEGORY_NAME } from '../categories/uncategorized-category';
import {
  countedTransactions,
  getReportsVersion,
  logReportGeneration,
} from './helpers/report-query.util';
import { dayOf } from './helpers/report-values.util';
import type { MonthlyReport } from './interfaces/monthly-report.interface';
import { TemplateReportRowsLoader } from './template-report-rows.loader';

/** A calendar month: daily trend, category and counterparty shares, and the change from the month before. */
@Injectable()
export class MonthlyReportGenerator {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly auditService: AuditService,
    private readonly rowsLoader: TemplateReportRowsLoader,
  ) {}

  /**
   * Generate monthly report
   */
  async generateMonthlyReport(
    workspaceId: string,
    year: number,
    month: number,
    viewerMemberId: string | null = null,
  ): Promise<MonthlyReport> {
    const version = await getReportsVersion(this.cacheManager, workspaceId);
    // Per viewer: the report names the merchants of the viewer's own private rows.
    const cacheKey = `reports:monthly:${workspaceId}:${version}:${viewerMemberId ?? '-'}:${year}:${month}`;
    const cached = await this.cacheManager.get<MonthlyReport>(cacheKey);
    if (cached) {
      return cached;
    }

    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0, 23, 59, 59, 999);

    // Get all transactions for the month, each repayment with the expense it counts under.
    const transactions = await joinPaidBack(
      countedTransactions(this.transactionRepository, workspaceId),
      'transaction',
      { select: true },
    )
      .leftJoinAndSelect('transaction.category', 'category')
      .leftJoinAndSelect('transaction.branch', 'branch')
      .leftJoinAndSelect('transaction.wallet', 'wallet')
      .andWhere('transaction.transactionDate >= :start', { start: startDate })
      .andWhere('transaction.transactionDate <= :end', { end: endDate })
      .getMany();
    redactPrivateRows(transactions, viewerMemberId);
    const money = await this.rowsLoader.toWorkspaceCurrency(workspaceId, transactions, {
      netRefunds: true,
    });

    // Calculate daily trends
    const dailyMap = new Map<string, { income: number; expense: number }>();
    transactions.forEach(t => {
      const dateKey = dayOf(t.transactionDate);
      const existing = dailyMap.get(dateKey) || { income: 0, expense: 0 };
      if (t.transactionType === TransactionType.INCOME) {
        existing.income += Number(t.amount ?? 0);
      } else {
        existing.expense += Number(t.amount ?? 0);
      }
      dailyMap.set(dateKey, existing);
    });

    const dailyTrends = Array.from(dailyMap.entries())
      .map(([date, data]) => ({
        date,
        income: roundToScale(data.income, money.currency),
        expense: roundToScale(data.expense, money.currency),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Calculate category distribution
    const categoryMap = new Map<string, { name: string; amount: number; count: number }>();
    transactions
      .filter(t => t.transactionType === TransactionType.EXPENSE)
      .forEach(t => {
        const categoryId = t.categoryId || 'uncategorized';
        const categoryName = t.category?.name || UNCATEGORIZED_CATEGORY_NAME;
        const existing = categoryMap.get(categoryId) || { name: categoryName, amount: 0, count: 0 };
        categoryMap.set(categoryId, {
          name: categoryName,
          amount: existing.amount + Number(t.amount ?? 0),
          count: existing.count + 1,
        });
      });

    const totalExpense = Array.from(categoryMap.values()).reduce((sum, c) => sum + c.amount, 0);
    const categoryDistribution = Array.from(categoryMap.entries())
      .map(([categoryId, data]) => ({
        categoryId,
        categoryName: data.name,
        amount: data.amount,
        percentage: totalExpense > 0 ? (data.amount / totalExpense) * 100 : 0,
        transactionCount: data.count,
      }))
      .sort((a, b) => b.amount - a.amount);

    // Calculate counterparty distribution: a repayment nets under its expense's (`payeeRowOf`).
    const counterpartyMap = new Map<string, { amount: number; count: number }>();
    transactions.forEach(t => {
      const name = payeeRowOf(t, viewerMemberId).counterpartyName;
      const existing = counterpartyMap.get(name) || { amount: 0, count: 0 };
      counterpartyMap.set(name, {
        amount: existing.amount + Number(t.amount ?? 0),
        count: existing.count + 1,
      });
    });

    const totalAmount = Array.from(counterpartyMap.values()).reduce((sum, c) => sum + c.amount, 0);
    const counterpartyDistribution = Array.from(counterpartyMap.entries())
      .map(([counterpartyName, data]) => ({
        counterpartyName,
        amount: data.amount,
        percentage: totalAmount > 0 ? (data.amount / totalAmount) * 100 : 0,
        transactionCount: data.count,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 20);

    // Calculate comparison with previous period
    const previousStartDate = new Date(year, month - 2, 1);
    const previousEndDate = new Date(year, month - 1, 0, 23, 59, 59, 999);

    const previousTransactions = await countedTransactions(this.transactionRepository, workspaceId)
      // The category tells a refund from income (`isRefundRow`), as for the month itself.
      .leftJoinAndSelect('transaction.category', 'category')
      .andWhere('transaction.transactionDate >= :start', { start: previousStartDate })
      .andWhere('transaction.transactionDate <= :end', { end: previousEndDate })
      .getMany();
    // The comparison's own unrated currencies are named too, not only this month's.
    const previous = await this.rowsLoader.toWorkspaceCurrency(workspaceId, previousTransactions, {
      netRefunds: true,
    });
    const monthUnrated = money.missingRates.length > 0;
    const previousUnrated = previous.missingRates.length > 0;
    money.missingRates = [...new Set([...money.missingRates, ...previous.missingRates])].sort();

    const currentIncome = transactions
      .filter(t => t.transactionType === TransactionType.INCOME)
      .reduce((sum, t) => sum + Number(t.amount ?? 0), 0);
    const currentExpense = transactions
      .filter(t => t.transactionType === TransactionType.EXPENSE)
      .reduce((sum, t) => sum + Number(t.amount ?? 0), 0);
    const currentDifference = currentIncome - currentExpense;

    const previousIncome = previousTransactions
      .filter(t => t.transactionType === TransactionType.INCOME)
      .reduce((sum, t) => sum + Number(t.amount ?? 0), 0);
    const previousExpense = previousTransactions
      .filter(t => t.transactionType === TransactionType.EXPENSE)
      .reduce((sum, t) => sum + Number(t.amount ?? 0), 0);
    const previousDifference = previousIncome - previousExpense;

    const incomeChange = currentIncome - previousIncome;
    const expenseChange = currentExpense - previousExpense;
    const differenceChange = currentDifference - previousDifference;

    // No rate, no total: every money figure of the comparison waits for the rate.
    // The month's own figures wait for the month's rates; the month before and the change need both.
    const known = (value: number): number | null => (monthUnrated ? null : value);
    const knownBefore = (value: number): number | null =>
      monthUnrated || previousUnrated ? null : value;
    const report: MonthlyReport = {
      month: month.toString(),
      year,
      ...money,
      // Sums and shares without the unrated rows would read as the whole month's.
      dailyTrends: monthUnrated ? [] : dailyTrends,
      categoryDistribution: monthUnrated ? [] : categoryDistribution,
      counterpartyDistribution: monthUnrated ? [] : counterpartyDistribution,
      comparison: {
        currentPeriod: {
          income: known(currentIncome),
          expense: known(currentExpense),
          difference: known(currentDifference),
        },
        previousPeriod: {
          income: previousUnrated ? null : previousIncome,
          expense: previousUnrated ? null : previousExpense,
          difference: previousUnrated ? null : previousDifference,
        },
        change: {
          incomeChange: knownBefore(incomeChange),
          expenseChange: knownBefore(expenseChange),
          differenceChange: knownBefore(differenceChange),
          incomeChangePercent: knownBefore(
            previousIncome > 0 ? (incomeChange / previousIncome) * 100 : 0,
          ),
          expenseChangePercent: knownBefore(
            previousExpense > 0 ? (expenseChange / previousExpense) * 100 : 0,
          ),
          differenceChangePercent: knownBefore(
            previousDifference !== 0 ? (differenceChange / Math.abs(previousDifference)) * 100 : 0,
          ),
        },
      },
      summary: {
        totalIncome: known(currentIncome),
        totalExpense: known(currentExpense),
        difference: known(currentDifference),
        transactionCount: transactions.length,
      },
    };

    // Log to audit
    await logReportGeneration(
      this.auditService,
      workspaceId,
      'monthly',
      `${year}-${month.toString().padStart(2, '0')}`,
    );

    return report;
  }
}
