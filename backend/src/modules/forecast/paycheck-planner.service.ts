import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { currencyOrOwn } from '../../common/utils/currency.util';
import { clockDate } from '../../common/utils/workspace-clock.util';
import {
  type PaycheckPlanQuery,
  type PaycheckPlanResponse,
  type PaycheckRate,
  type PayPeriodContext,
  periodBounds,
  periodOf,
  shiftMonth,
} from '../../contracts';
import { Transaction } from '../../entities/transaction.entity';
import { DashboardService } from '../dashboard/dashboard.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { PayPeriodService } from '../pay-period/pay-period.service';
import { orCalendar } from '../pay-period/pay-period-dates';
import { TaxReserveService } from '../tax/tax-reserve.service';
import { addDays, detectRecurringIncome, formatDateOnly } from './forecast.engine';
import { ForecastService } from './forecast.service';
import { toPlanCommitments } from './paycheck-commitments';
import {
  planAccount,
  readCommitmentCurrencies,
  readIncomeRows,
  readOutsideAccounts,
  readSpendingAccounts,
  readSubscriptionPayments,
} from './paycheck-data';
import {
  type PeriodBounds,
  type PlanCommitment,
  periodsFromPaydays,
  planPeriods,
} from './paycheck-planner';
import { assembleStreams, chooseStreams } from './paycheck-streams';
import { hasUnratedCurrency } from './paycheck-unrated';

/** The current period and the next three. */
const PERIOD_COUNT = 4;
/** Paydays and commitments are read a year ahead: four monthly periods fit with room. */
const PROJECTION_DAYS = 365;
const INCOME_LOOKBACK_MONTHS = 12;

/**
 * `GET /forecast/paychecks`: payday to payday. Paydays come from the payers
 * the history repeats and the receivables the workspace declared; bills and
 * subscriptions from the dashboard's commitments (one definition of what is
 * owed), goal contributions from the forecast, the tax reserve as the
 * forecast's safe-to-spend takes it. Everything is in the workspace currency
 * at today's rates, and the answer names each rate it used.
 */
@Injectable()
export class PaycheckPlannerService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly dashboardService: DashboardService,
    private readonly forecastService: ForecastService,
    private readonly exchangeRatesService: ExchangeRatesService,
    @Optional()
    private readonly payPeriods?: PayPeriodService,
    @Optional()
    private readonly taxReserveService?: TaxReserveService,
  ) {}

  async plan(
    workspaceId: string,
    query: PaycheckPlanQuery,
    viewerMemberId: string | null,
  ): Promise<PaycheckPlanResponse> {
    const now = await clockDate(this.transactionRepository, workspaceId);
    const today = formatDateOnly(now);
    const horizonEnd = addDays(today, PROJECTION_DAYS - 1);
    const since = formatDateOnly(
      new Date(now.getFullYear(), now.getMonth() - INCOME_LOOKBACK_MONTHS, 1),
    );
    const currency = await this.dashboardService.getWorkspaceCurrency(workspaceId);
    const quotes = new Map<string, Promise<PaycheckRate>>();
    const rateOf = (code: string | null | undefined): Promise<PaycheckRate> => {
      const from = currencyOrOwn(code, currency);
      const cached = quotes.get(from);
      if (cached) return cached;
      const quote = this.exchangeRatesService
        .getRateQuote(from, currency, now, { workspaceId }) // not money: the plan states the quote's own day (`rateDate`)
        .then(found => ({
          currency: from,
          rate: found?.rate ?? null,
          rateDate: found?.rateDate ?? null,
        }));
      quotes.set(from, quote);
      return quote;
    };
    // No known rate: the plan is unknown (`hasUnratedCurrency`); 1 only keeps the sums finite.
    const convert = async (amount: number, code: string | null | undefined) =>
      amount * ((await rateOf(code)).rate ?? 1);

    // Receivables and goal instalments convert inside the forecast: what it left unrated is noted here.
    this.forecastService.forecastRates.begin();
    const asked = query.walletIds ? new Set(query.walletIds) : null;
    const reading = readSpendingAccounts(
      this.transactionRepository,
      this.exchangeRatesService,
      workspaceId,
    );
    const [commitments, receivables, goals, incomeRows, accounts, context] = await Promise.all([
      // Bills of a card the starting cash holds cost only their interest (#1119).
      reading.then(found => {
        const ids = found.filter(account => asked?.has(account.id)).map(account => account.id);
        return this.dashboardService.getCommitments(
          workspaceId,
          PROJECTION_DAYS,
          ids.length > 0 ? new Set(ids) : null,
        );
      }),
      this.forecastService.receivableEvents(workspaceId, currency, today, horizonEnd),
      this.forecastService.goalEvents(workspaceId, currency, today, horizonEnd),
      readIncomeRows(this.transactionRepository, workspaceId, viewerMemberId, since),
      reading,
      this.payPeriods ? this.payPeriods.contextFor(workspaceId, now) : null,
    ]);

    const incomes = await Promise.all(
      incomeRows.map(async row => ({
        counterpartyName: row.counterpartyName,
        transactionDate: row.transactionDate,
        amount: await convert(Number.parseFloat(row.amount) || 0, row.currency),
        unrated:
          hasUnratedCurrency([await rateOf(row.currency)]) &&
          currencyOrOwn(row.currency, currency) !== currency,
      })),
    );
    const detected = detectRecurringIncome(incomes, today).map(income => {
      const payer = income.label.toLowerCase();
      const own = incomes.filter(
        row => (row.counterpartyName ?? '').trim().toLowerCase() === payer,
      );
      return {
        income,
        paydays: own.map(row => row.transactionDate),
        unrated: own.some(row => row.unrated),
      };
    });
    const { streams, extras } = assembleStreams(detected, receivables, today, horizonEnd);
    const selected = chooseStreams(streams, query.streams);
    const chosen = streams.filter(item => selected.has(item.stream.id));
    const lastPayday =
      chosen
        .map(item => item.lastDate)
        .filter((date): date is string => date !== null)
        .sort()
        .pop() ?? null;
    const fromPaydays = periodsFromPaydays(
      today,
      lastPayday,
      chosen.flatMap(item => item.paydays.map(payday => payday.date)),
      PERIOD_COUNT,
    );
    const periods = fromPaydays.length > 0 ? fromPaydays : monthPeriods(context, today);

    const picked = asked ? accounts.filter(account => asked.has(account.id)) : [];
    let cash = commitments.openingBalance ?? 0;
    if (picked.length > 0) {
      cash = 0;
      // The money no account holds has no chip: it stays in whichever accounts are picked.
      const outside = await readOutsideAccounts(this.transactionRepository, workspaceId);
      for (const account of [...picked, ...outside]) {
        cash += await convert(Number.parseFloat(account.balance) || 0, account.currency);
      }
    }

    // Starting cash is unknown when the default sum (null) or a picked account lacks a rate.
    const unknownCash =
      picked.length > 0
        ? picked.some(account => account.unconverted.length > 0)
        : commitments.openingBalance === null;

    const subscriptionIds = [
      ...new Set(
        commitments.items.filter(item => item.source === 'subscription').map(item => item.sourceId),
      ),
    ];
    const [payments, otherCurrencies] = await Promise.all([
      readSubscriptionPayments(this.transactionRepository, workspaceId, subscriptionIds),
      readCommitmentCurrencies(this.transactionRepository, workspaceId, today),
    ]);
    const owed: PlanCommitment[] = [
      ...toPlanCommitments(commitments.items, payments, today),
      ...goals.map(goal => ({
        date: goal.date,
        label: goal.label,
        amount: -goal.amount,
        kind: 'goal' as const,
        sourceId: goal.sourceId,
        isOverdue: false,
      })),
    ];
    const reserve = await this.taxReserve(workspaceId, now);
    const taxReserve = reserve.total === null ? 0 : await convert(reserve.total, reserve.currency);
    // An unknown reserve (a row with no rate) leaves the plan unknown, not too generous.
    const reserveUnknown = reserve.total === null;
    if (taxReserve > 0) {
      owed.push({
        date: today,
        label: 'tax',
        amount: taxReserve,
        kind: 'tax',
        sourceId: 'tax-reserve',
        isOverdue: false,
      });
    }

    const buffer = query.buffer ?? 0;
    // Receivables and goals the forecast found no rate for, and a reserve with an unrated row.
    const unrated = this.forecastService.forecastRates.finish().missingRates ?? [];
    const noRate = new Set([
      ...unrated,
      ...(reserve.total === null ? reserve.missingRateCurrencies : []),
    ]);
    const usedCurrencies = new Set([
      ...(picked.length > 0 ? picked : accounts).map(account => account.currency),
      ...incomeRows.map(row => row.currency),
      ...otherCurrencies,
      // Commitments, receivables and goals left out for want of a rate are named here too.
      ...(commitments.missingRates ?? []),
      ...unrated,
      ...(reserve.total && reserve.total > 0 ? [reserve.currency] : []),
      // A reserve that is unknown names the currencies it lacks a rate for.
      ...(reserve.total === null ? reserve.missingRateCurrencies : []),
    ]);
    const rates = (
      await Promise.all(
        [...usedCurrencies]
          .map(code => currencyOrOwn(code, currency))
          .filter((code, index, all) => code !== currency && all.indexOf(code) === index)
          .map(rateOf),
      )
    )
      // These stay unrated even when today has a quote (a goal or a reserve row lacked one on its
      // own day), so the plan is unknown and names them.
      .map(rate => (noRate.has(rate.currency) ? { ...rate, rate: null, rateDate: null } : rate))
      .sort((a, b) => a.currency.localeCompare(b.currency));

    return {
      currency,
      today,
      basis: fromPaydays.length > 0 ? 'paydays' : 'month',
      incomeStatus: detected.length > 0 ? 'regular' : incomeRows.length > 0 ? 'irregular' : 'none',
      buffer,
      streams: streams.map(item => ({ ...item.stream, selected: selected.has(item.stream.id) })),
      accounts: accounts.map(account =>
        planAccount(account, picked.length > 0 ? picked.includes(account) : true),
      ),
      rates,
      periods:
        hasUnratedCurrency(rates) || unknownCash || reserveUnknown
          ? []
          : planPeriods({
              today,
              cash,
              buffer,
              periods,
              paydays: [...streams.flatMap(item => item.paydays), ...extras],
              commitments: owed,
            }),
    };
  }

  /** What the forecast takes out of safe-to-spend for tax, in the reserve's own currency. */
  private async taxReserve(
    workspaceId: string,
    now: Date,
  ): Promise<{ total: number | null; currency: string; missingRateCurrencies: string[] }> {
    if (!this.taxReserveService) return { total: 0, currency: '', missingRateCurrencies: [] };
    const { total, currency, missingRateCurrencies } = await this.taxReserveService.getReserve(
      workspaceId,
      now,
    );
    return { total, currency, missingRateCurrencies };
  }
}

/** Without a payday ahead, the workspace's own months: the current one and the next three. */
function monthPeriods(context: PayPeriodContext | null, today: string): PeriodBounds[] {
  const rule = orCalendar(context);
  const current = periodOf(rule, today);
  return Array.from({ length: PERIOD_COUNT }, (_, index) => {
    const bounds = periodBounds(rule, shiftMonth(current, index));
    return { start: bounds.from, end: bounds.to, nextPayday: null };
  });
}
