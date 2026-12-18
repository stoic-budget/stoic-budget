import { formatMoney, moneyOrDash } from '../../common/utils/format-money.util';
import type { NetWorthResponse } from '../../contracts';
import type { GoalWithProgress } from '../goals/goal-view.util';
import type { DailyReport } from '../reports/interfaces/daily-report.interface';
import type { MonthlyReport } from '../reports/interfaces/monthly-report.interface';
import { renderTelegramMessage } from './telegram-translations';

/** The bot's daily and monthly report messages, every amount with its currency. */
export function formatDailyReportMessage(
  locale: string,
  date: string,
  report: DailyReport,
): string {
  const lines: string[] = [];
  // A total the report withheld for want of an exchange rate is a dash.
  const amount = (value: number | null) =>
    value === null ? '—' : formatAmount(value, locale, report.currency);
  lines.push(renderTelegramMessage(locale, 'daily_header', { date }));
  lines.push(
    renderTelegramMessage(locale, 'income_line', {
      amount: amount(report.income.totalAmount),
      count: report.income.transactionCount,
    }),
  );
  lines.push(
    renderTelegramMessage(locale, 'expense_line', {
      amount: amount(report.expense.totalAmount),
      count: report.expense.transactionCount,
    }),
  );
  lines.push(
    renderTelegramMessage(locale, 'daily_total', {
      amount: amount(report.summary.difference),
    }),
  );

  if (report.income.topCounterparties.length > 0) {
    lines.push('', renderTelegramMessage(locale, 'top_income_header'));
    report.income.topCounterparties.slice(0, 5).forEach((item, idx) => {
      lines.push(
        renderTelegramMessage(locale, 'list_item', {
          index: idx + 1,
          name: item.name,
          amount: amount(item.amount),
          count: item.count,
        }),
      );
    });
  }

  if (report.expense.topCategories.length > 0) {
    lines.push('', renderTelegramMessage(locale, 'top_expense_header'));
    report.expense.topCategories.slice(0, 5).forEach((item, idx) => {
      lines.push(
        renderTelegramMessage(locale, 'list_item', {
          index: idx + 1,
          name: item.categoryName,
          amount: amount(item.amount),
          count: item.count,
        }),
      );
    });
  }

  if (report.missingRates.length > 0) {
    lines.push(
      '',
      renderTelegramMessage(locale, 'report_missing_rates', {
        currencies: report.missingRates.join(', '),
      }),
    );
  }
  return lines.join('\n');
}

export function formatMonthlyReportMessage(
  locale: string,
  year: number,
  month: number,
  report: MonthlyReport,
): string {
  const lines: string[] = [];
  // A total the report withheld for want of an exchange rate is a dash.
  const amount = (value: number | null) =>
    value === null ? '—' : formatAmount(value, locale, report.currency);
  const period = `${String(month).padStart(2, '0')}.${year}`;
  lines.push(renderTelegramMessage(locale, 'monthly_header', { period }));
  lines.push(
    renderTelegramMessage(locale, 'monthly_income', {
      amount: amount(report.summary.totalIncome),
    }),
  );
  lines.push(
    renderTelegramMessage(locale, 'monthly_expense', {
      amount: amount(report.summary.totalExpense),
    }),
  );
  lines.push(
    renderTelegramMessage(locale, 'monthly_diff', {
      amount: amount(report.summary.difference),
      count: report.summary.transactionCount,
    }),
  );

  if (report.categoryDistribution.length > 0) {
    lines.push('', renderTelegramMessage(locale, 'top_categories_header'));
    report.categoryDistribution.slice(0, 5).forEach((item, idx) => {
      lines.push(
        renderTelegramMessage(locale, 'category_item', {
          index: idx + 1,
          name: item.categoryName,
          amount: amount(item.amount),
          percent: item.percentage.toFixed(1),
        }),
      );
    });
  }

  if (report.counterpartyDistribution.length > 0) {
    lines.push('', renderTelegramMessage(locale, 'top_counterparties_header'));
    report.counterpartyDistribution.slice(0, 5).forEach((item, idx) => {
      lines.push(
        renderTelegramMessage(locale, 'counterparty_item', {
          index: idx + 1,
          name: item.counterpartyName,
          amount: amount(item.amount),
          percent: item.percentage.toFixed(1),
        }),
      );
    });
  }

  if (report.missingRates.length > 0) {
    lines.push(
      '',
      renderTelegramMessage(locale, 'report_missing_rates', {
        currencies: report.missingRates.join(', '),
      }),
    );
  }
  return lines.join('\n');
}

/** With the currency, as a report's amounts are all in one (#598). */
function formatAmount(value: number | null | undefined, locale: string, currency: string): string {
  return `${formatMoney(value || 0, locale)} ${currency}`;
}

/** The /networth reply: the figure, how it moved over 30 days and a warning when much of it is risky. */
export function formatNetWorthMessage(locale: string, netWorth: NetWorthResponse): string {
  const lines = [
    renderTelegramMessage(locale, 'networth_header', {
      value: moneyOrDash(netWorth.current, locale),
      currency: netWorth.currency,
    }),
  ];
  const { change, changePercent } = netWorth;
  // No rate for one of the accounts: no change to report either.
  if (change !== null && changePercent !== null) {
    lines.push(
      renderTelegramMessage(locale, change >= 0 ? 'networth_change_up' : 'networth_change_down', {
        amount: formatMoney(Math.abs(change), locale),
        percent: Math.abs(changePercent),
        currency: netWorth.currency,
      }),
    );
  } else if (change !== null && change !== 0) {
    lines.push(
      renderTelegramMessage(locale, 'networth_change_no_percent', {
        amount: formatMoney(change, locale),
        currency: netWorth.currency,
      }),
    );
  }
  if (netWorth.riskyPercent !== null && netWorth.riskyPercent > 20) {
    lines.push(
      '',
      renderTelegramMessage(locale, 'networth_risky_warning', {
        percent: Math.round(netWorth.riskyPercent),
        threshold: 20,
      }),
    );
  }
  lines.push(...missingRateLines(locale, netWorth.missingRates));
  return lines.join('\n');
}

/** The closing lines that name the currencies with no rate; none when every figure is known. */
const missingRateLines = (locale: string, currencies: readonly string[]): string[] =>
  currencies.length > 0
    ? [
        '',
        renderTelegramMessage(locale, 'report_missing_rates', {
          currencies: currencies.join(', '),
        }),
      ]
    : [];

/** The /goals reply: each goal with what is saved, a dash where that has no rate. */
export function formatGoalsMessage(locale: string, goals: GoalWithProgress[]): string {
  const lines = [renderTelegramMessage(locale, 'goals_header'), ''];
  const unrated = new Set<string>();
  for (const goal of goals) {
    if (goal.currentAmount === null && goal.account) {
      for (const code of goal.account.unconvertedCurrencies ?? [goal.account.currency]) {
        unrated.add(code);
      }
    }
    lines.push(
      renderTelegramMessage(locale, 'goal_item', {
        name: goal.name,
        current: moneyOrDash(goal.currentAmount, locale),
        target: formatMoney(goal.targetAmount, locale),
        currency: goal.currency,
        percent: goal.percent === null ? '—' : Math.round(goal.percent),
      }),
    );
  }
  lines.push(...missingRateLines(locale, [...unrated].sort()));
  return lines.join('\n');
}

/** The /goals reply: the open goals, or an empty state telling "none yet" from "all done". */
export function formatGoalsReply(locale: string, goals: GoalWithProgress[]): string {
  const open = goals.filter(goal => !goal.completedAt);
  if (open.length > 0) return formatGoalsMessage(locale, open);
  return renderTelegramMessage(locale, goals.length > 0 ? 'goals_all_done' : 'goals_empty');
}
