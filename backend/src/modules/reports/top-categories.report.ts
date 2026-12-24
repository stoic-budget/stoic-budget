import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { flowAmountOf } from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import { joinPaidBack, payeeRowOf } from '../../common/utils/repayment-payee.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { TopCategoriesQuery } from '../../contracts';
import { addDays, formatDay, parseDay } from '../../contracts/money/day';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { UNCATEGORIZED_CATEGORY_NAME } from '../categories/uncategorized-category';
import { wasLeftOut } from '../exchange-rates/day-converter';
import { applyReportFilters } from './helpers/report-filters.util';
import { countedTransactions } from './helpers/report-query.util';
import type { TopCategoriesReport as TopCategoriesResult } from './interfaces/top-categories-report.interface';
import { TemplateReportRowsLoader } from './template-report-rows.loader';

/** Where the money went: the largest categories, banks and counterparties in a period. */
@Injectable()
export class TopCategoriesReport {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly rowsLoader: TemplateReportRowsLoader,
  ) {}

  async getTopCategoriesReport(
    workspaceId: string,
    query: TopCategoriesQuery,
    selfMemberId: string | null = null,
  ): Promise<TopCategoriesResult> {
    const safeLimit = Number.isFinite(query.limit)
      ? Math.min(Math.max(query.limit || 20, 1), 100)
      : 20;
    const now = parseDay(await clockToday(this.transactionRepository, workspaceId));
    const to = query.dateTo ? new Date(query.dateTo) : now;
    const from = query.dateFrom ? new Date(query.dateFrom) : parseDay(addDays(formatDay(to), -30));

    // A repayment's expense: the repayment counts under its counterparty (`payeeRowOf`).
    const qb = joinPaidBack(
      countedTransactions(this.transactionRepository, workspaceId),
      'transaction',
      {
        select: true,
      },
    )
      .leftJoinAndSelect('transaction.category', 'category')
      .leftJoinAndSelect('transaction.statement', 'statement')
      .andWhere('transaction.transactionDate >= :from', { from })
      .andWhere('transaction.transactionDate <= :to', { to });

    applyReportFilters(qb, query, selfMemberId);

    if (query.has) {
      const hasTokens = query.has
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
      if (hasTokens.includes('errors')) {
        qb.andWhere('(statement.status = :errorStatus OR statement.errorMessage IS NOT NULL)', {
          errorStatus: 'error',
        });
      }
      if (hasTokens.includes('transactions')) {
        qb.andWhere('COALESCE(statement.totalTransactions, 0) > 0');
      }
      if (hasTokens.includes('dateRange')) {
        qb.andWhere(
          '(statement.statementDateFrom IS NOT NULL OR statement.statementDateTo IS NOT NULL)',
        );
      }
      if (hasTokens.includes('currency')) {
        qb.andWhere('statement.currency IS NOT NULL');
      }
    }

    // Every row of the period: a cap on the most recently changed ones understated the totals (#598).
    const transactions = redactPrivateRows(
      await qb.orderBy('transaction.updatedAt', 'DESC').getMany(),
      selfMemberId,
    );
    // What each row holds before conversion, to tell a gap (no rate) from a figure that rounds to 0.
    const rawAmounts = new Map(transactions.map(row => [row, flowAmountOf(row)]));
    const money = await this.rowsLoader.toWorkspaceCurrency(workspaceId, transactions, {
      netRefunds: true,
    });
    const missing = { missing: money.missingRates };

    const totals = {
      income: 0,
      expense: 0,
      net: 0,
      transactions: transactions.length,
    };

    const categoryMap = new Map<
      string,
      {
        id: string | null;
        name: string;
        amount: number;
        transactions: number;
        type: TransactionType;
        color?: string | null;
        icon?: string | null;
        unrated?: boolean;
      }
    >();
    const bankMap = new Map<
      string,
      { bankName: string; amount: number; statements: number; unrated?: boolean }
    >();
    const counterpartyMap = new Map<
      string,
      {
        name: string;
        amount: number;
        transactions: number;
        type: TransactionType;
        unrated?: boolean;
      }
    >();

    transactions.forEach(transaction => {
      // A refund is a negative expense, so the amount keeps its sign.
      const amount = Number(transaction.amount || 0);
      const leftOut = wasLeftOut(
        missing,
        { amount: rawAmounts.get(transaction) ?? 0, currency: transaction.currency },
        amount,
      );
      if (!(amount || leftOut)) {
        return;
      }

      if (transaction.transactionType === TransactionType.INCOME) {
        totals.income += amount;
      } else {
        totals.expense += amount;
      }

      // One entry per category and type: money back into a category it was spent from is income
      // under that category, not part of what it cost, so each type's entries add up to its total.
      const categoryKey = `${transaction.category?.id || 'without-category'}:${transaction.transactionType}`;
      const categoryName =
        (transaction.category?.name || UNCATEGORIZED_CATEGORY_NAME).trim() ||
        UNCATEGORIZED_CATEGORY_NAME;
      const categoryCurrent = categoryMap.get(categoryKey) || {
        id: transaction.category?.id || null,
        name: categoryName,
        amount: 0,
        transactions: 0,
        type: transaction.transactionType,
        color: transaction.category?.color,
        icon: transaction.category?.icon,
      };
      categoryCurrent.amount += amount;
      categoryCurrent.transactions += 1;
      if (leftOut) categoryCurrent.unrated = true;
      categoryMap.set(categoryKey, categoryCurrent);

      const bankName = (transaction.statement?.bankName || 'Unknown').trim() || 'Unknown';
      const bankCurrent = bankMap.get(bankName) || {
        bankName,
        amount: 0,
        statements: 0,
      };
      bankCurrent.amount += amount;
      bankCurrent.statements += 1;
      if (leftOut) bankCurrent.unrated = true;
      bankMap.set(bankName, bankCurrent);

      const counterparty = payeeRowOf(transaction, selfMemberId).counterpartyName;
      const counterpartyName = (counterparty || 'Без названия').trim() || 'Без названия';
      const counterpartyCurrent = counterpartyMap.get(counterpartyName) || {
        name: counterpartyName,
        amount: 0,
        transactions: 0,
        type: transaction.transactionType,
      };
      counterpartyCurrent.amount += amount;
      counterpartyCurrent.transactions += 1;
      if (leftOut) counterpartyCurrent.unrated = true;
      counterpartyMap.set(counterpartyName, counterpartyCurrent);
    });

    // Converted amounts add up with float tails: every figure is to the cent.
    totals.income = roundToScale(totals.income, money.currency);
    totals.expense = roundToScale(totals.expense, money.currency);
    totals.net = roundToScale(totals.income - totals.expense, money.currency);

    const totalFlow = totals.income + totals.expense;
    // No rate, no ranking by money and no cut: either would drop an entry nobody can size.
    const unrated = money.missingRates.length > 0;
    const limit = unrated ? undefined : safeLimit;
    const categories = Array.from(categoryMap.values())
      .sort((a, b) => (unrated ? b.transactions - a.transactions : b.amount - a.amount))
      .slice(0, limit)
      .map(({ unrated, ...item }) => ({
        ...item,
        amount: unrated ? null : roundToScale(item.amount, money.currency),
        percentage:
          unrated || money.missingRates.length > 0
            ? null
            : totalFlow > 0
              ? Number(((item.amount / totalFlow) * 100).toFixed(2)) // not money: a percentage of the total flow
              : 0,
      }));

    const banks = Array.from(bankMap.values())
      .sort((a, b) => (unrated ? b.statements - a.statements : b.amount - a.amount))
      .slice(0, limit)
      .map(({ unrated, ...item }) => ({
        ...item,
        amount: unrated ? null : roundToScale(item.amount, money.currency),
        percentage:
          unrated || money.missingRates.length > 0
            ? null
            : totalFlow > 0
              ? Number(((item.amount / totalFlow) * 100).toFixed(2)) // not money: a percentage of the total flow
              : 0,
      }));

    const counterparties = Array.from(counterpartyMap.values())
      .sort((a, b) => (unrated ? b.transactions - a.transactions : b.amount - a.amount))
      .slice(0, limit)
      .map(({ unrated, ...item }) => ({
        ...item,
        amount: unrated ? null : roundToScale(item.amount, money.currency),
        percentage:
          unrated || money.missingRates.length > 0
            ? null
            : totalFlow > 0
              ? Number(((item.amount / totalFlow) * 100).toFixed(2)) // not money: a percentage of the total flow
              : 0,
      }));

    return {
      ...money,
      period: {
        from: formatDay(from),
        to: formatDay(to),
      },
      // No rate, no total: a dash for the three money totals, the count stays.
      totals:
        money.missingRates.length > 0
          ? { ...totals, income: null, expense: null, net: null }
          : totals,
      categories,
      banks,
      counterparties,
    };
  }
}
