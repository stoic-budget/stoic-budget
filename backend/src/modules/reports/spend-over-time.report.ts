import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  flowAmountSql,
  incomeSideSql,
  netFlowAmountSql,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { SpendOverTimeQuery } from '../../contracts';
import { formatDay, parseDay } from '../../contracts/money/day';
import { Transaction } from '../../entities/transaction.entity';
import { applyReportFilters } from './helpers/report-filters.util';
import { countedTransactions } from './helpers/report-query.util';
import {
  formatMonthLabel,
  formatMonthPeriod,
  getIsoWeekInfo,
  toDateKey,
  toEndOfUtcDay,
  toStartOfUtcDay,
} from './helpers/report-values.util';
import type {
  SpendOverTimePoint,
  SpendOverTimeResult,
} from './interfaces/spend-over-time.interface';
import { TemplateReportRowsLoader } from './template-report-rows.loader';

/** Income, expense and net per day, week, month, quarter or year, empty periods included. */
@Injectable()
export class SpendOverTimeReport {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly rowsLoader: TemplateReportRowsLoader,
  ) {}

  async getSpendOverTimeReport(
    workspaceId: string,
    query: SpendOverTimeQuery,
    selfMemberId: string | null = null,
  ): Promise<SpendOverTimeResult> {
    const now = parseDay(await clockToday(this.transactionRepository, workspaceId));
    const endDate = query.dateTo ? new Date(query.dateTo) : now;
    const startDate = query.dateFrom
      ? new Date(query.dateFrom)
      : new Date(new Date(endDate).setDate(endDate.getDate() - 30));
    const groupBy = query.groupBy || 'day';

    const from = toStartOfUtcDay(startDate);
    const to = toEndOfUtcDay(endDate);

    const qb = countedTransactions(this.transactionRepository, workspaceId)
      // Rows without a statement (cash, approved receipts) are spending too.
      .leftJoin('transaction.statement', 'statement')
      .leftJoin('transaction.category', 'category')
      .andWhere('transaction.transactionDate >= :from', { from })
      .andWhere('transaction.transactionDate <= :to', { to });

    applyReportFilters(qb, query, selfMemberId);

    if (typeof query.exported === 'boolean') {
      if (query.exported) {
        qb.andWhere('statement.processedAt IS NOT NULL');
      } else {
        qb.andWhere('statement.processedAt IS NULL');
      }
    }

    if (typeof query.paid === 'boolean') {
      if (query.paid) {
        qb.andWhere('statement.statementDateTo IS NOT NULL');
      } else {
        qb.andWhere('statement.statementDateTo IS NULL');
      }
    }

    const dayPeriodExpr = "TO_CHAR(transaction.transactionDate, 'YYYY-MM-DD')";
    const monthPeriodExpr = "TO_CHAR(transaction.transactionDate, 'YYYY-MM')";
    const weekPeriodExpr =
      "TO_CHAR(transaction.transactionDate, 'IYYY') || '-W' || TO_CHAR(transaction.transactionDate, 'IW')";
    const quarterPeriodExpr =
      "TO_CHAR(transaction.transactionDate, 'YYYY') || '-Q' || TO_CHAR(transaction.transactionDate, 'Q')";
    const yearPeriodExpr = "TO_CHAR(transaction.transactionDate, 'YYYY')";

    const periodExpr =
      groupBy === 'year'
        ? yearPeriodExpr
        : groupBy === 'quarter'
          ? quarterPeriodExpr
          : groupBy === 'month'
            ? monthPeriodExpr
            : groupBy === 'week'
              ? weekPeriodExpr
              : dayPeriodExpr;

    const rows = await qb
      .select(`${periodExpr}`, 'period')
      .addSelect(
        `SUM(CASE WHEN ${incomeSideSql('transaction')} THEN ${flowAmountSql('transaction')} ELSE 0 END)`,
        'income',
      )
      .addSelect(
        `SUM(CASE WHEN ${spendingSideSql('transaction')} THEN ${netFlowAmountSql('transaction')} ELSE 0 END)`,
        'expense',
      )
      .addSelect('COUNT(transaction.id)', 'count')
      // Summed per currency and day, then converted at that day's rate (#598).
      .addSelect('transaction.currency', 'currency')
      .addSelect(dayPeriodExpr, 'day')
      .groupBy('period')
      .addGroupBy('transaction.currency')
      .addGroupBy('day')
      .getRawMany<{
        period: string;
        income: string;
        expense: string;
        count: string;
        currency: string;
        day: string;
      }>();
    const { currency, convert } = await this.rowsLoader.dayConverter(workspaceId, rows);

    const valuesByPeriod = new Map<string, { income: number; expense: number; count: number }>();
    for (const row of rows) {
      const value = valuesByPeriod.get(row.period) ?? { income: 0, expense: 0, count: 0 };
      value.income = roundToScale(
        value.income + convert(row.income, row.currency, row.day),
        currency,
      );
      value.expense = roundToScale(
        value.expense + convert(row.expense, row.currency, row.day),
        currency,
      );
      value.count += Number(row.count || 0);
      valuesByPeriod.set(row.period, value);
    }

    const points: SpendOverTimePoint[] = [];

    const cursor = toStartOfUtcDay(from);
    const endCursor = toStartOfUtcDay(to);
    // Start on the first day of the period `from` falls in, so the fixed steps
    // below visit every week or quarter of the range, the last one included (#1118).
    if (groupBy === 'week') {
      cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));
    } else if (groupBy === 'quarter') {
      cursor.setUTCMonth(cursor.getUTCMonth() - (cursor.getUTCMonth() % 3), 1);
    }
    const totals = { income: 0, expense: 0, net: 0, count: 0 };

    while (cursor <= endCursor) {
      let period = '';
      let label = '';

      if (groupBy === 'month') {
        period = formatMonthPeriod(cursor);
        label = formatMonthLabel(cursor);
      } else if (groupBy === 'quarter') {
        const year = cursor.getUTCFullYear();
        const quarter = Math.floor(cursor.getUTCMonth() / 3) + 1;
        period = `${year}-Q${quarter}`;
        label = `Q${quarter} ${year}`;
      } else if (groupBy === 'year') {
        period = `${cursor.getUTCFullYear()}`;
        label = period;
      } else if (groupBy === 'week') {
        const { year, week } = getIsoWeekInfo(cursor);
        const weekString = `${week}`.padStart(2, '0');
        period = `${year}-W${weekString}`;
        label = `Week ${weekString}`;
      } else {
        period = toDateKey(cursor);
        label = period;
      }

      const current = valuesByPeriod.get(period) || { income: 0, expense: 0, count: 0 };
      const net = current.income - current.expense;
      points.push({
        period,
        label,
        income: current.income,
        expense: current.expense,
        net: roundToScale(net, currency),
        count: current.count,
      });

      totals.income += current.income;
      totals.expense += current.expense;
      totals.net += net;
      totals.count += current.count;

      if (groupBy === 'month') {
        cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      } else if (groupBy === 'quarter') {
        cursor.setUTCMonth(cursor.getUTCMonth() + 3, 1);
      } else if (groupBy === 'year') {
        cursor.setUTCFullYear(cursor.getUTCFullYear() + 1, 0, 1);
      } else if (groupBy === 'week') {
        cursor.setUTCDate(cursor.getUTCDate() + 7);
      } else {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      cursor.setUTCHours(0, 0, 0, 0);
    }

    const avgPerPeriod = points.length ? totals.net / points.length : 0;
    const unrated = convert.missing.length > 0;

    return {
      groupBy,
      currency,
      missingRates: convert.missing,
      dateFrom: formatDay(from),
      dateTo: formatDay(to),
      // Periods added up without the unrated rows would read as the whole.
      points: unrated ? [] : points,
      // Converted amounts add up with float tails: every figure is rounded to
      // the currency's own digits, fils for KWD (#2118).
      // No rate, no total: the money totals wait for the rate, the count stays.
      totals: {
        income: unrated ? null : roundToScale(totals.income, currency),
        expense: unrated ? null : roundToScale(totals.expense, currency),
        net: unrated ? null : roundToScale(totals.net, currency),
        count: totals.count,
        avgPerPeriod: unrated ? null : roundToScale(avgPerPeriod, currency),
      },
    };
  }
}
