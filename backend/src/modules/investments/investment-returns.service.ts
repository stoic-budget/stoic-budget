import { Injectable } from '@nestjs/common';
import type {
  MissingRate,
  ReturnsFlag,
  ReturnsFlagCode,
  ReturnsRange,
  ReturnsResponse,
  ReturnsSource,
} from '../../contracts';
import { BalanceHistoryService } from '../balance/balance-history.service';
import { everyDay, latestOnOrBefore, presetWindowStart } from '../balance/snapshot-series';
import { CryptoHoldingsService } from '../crypto/crypto-holdings.service';
import { CurrencyConverter, normalizeCurrencyCode } from '../exchange-rates/currency-converter';
import { todayFor, wasLeftOut } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { earliestMissing } from '../exchange-rates/missing-days';
import { unratedFlows } from './account-flow-totals';
import { HoldingHistoryService } from './holding-history.service';
import { InvestmentFlowsService } from './investment-flows.service';
import { InvestmentsService } from './investments.service';
import { MetalsService } from './metals.service';
import {
  cryptoSource,
  dedupe,
  metalsSource,
  priceNotes,
  type TrackedSource,
} from './returns-sources';
import {
  buildSeries,
  historyStart,
  openingValue,
  periodRow,
  summarize,
  UNKNOWN_SUMMARY,
} from './returns-summary';

interface HistoryPoint {
  accountId: string;
  snapshotDate: string;
  date: string;
  amount: number;
  currency: string;
}

/**
 * What the investments made over a window: value at both ends, the money
 * that moved in and out between them, and the return on it.
 *
 * Every line the return is computed over has to answer three questions
 * honestly — what was it worth at the start, what went in and out and when,
 * what is it worth now. A line that cannot is still listed with its value,
 * but left out of the return and flagged with what is missing.
 */
@Injectable()
export class InvestmentReturnsService {
  constructor(
    private readonly investmentsService: InvestmentsService,
    private readonly flowsService: InvestmentFlowsService,
    private readonly metalsService: MetalsService,
    private readonly cryptoHoldingsService: CryptoHoldingsService,
    private readonly historyService: BalanceHistoryService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly holdingHistory: HoldingHistoryService,
  ) {}

  async getReturns(workspaceId: string, range: ReturnsRange): Promise<ReturnsResponse> {
    const currency = await this.investmentsService.workspaceCurrency(workspaceId);
    const to = await todayFor(this.exchangeRatesService, workspaceId);
    const flags: ReturnsFlag[] = [];
    const gaps: MissingRate[] = [];

    const tracked = await this.loadTracked(workspaceId, currency, to, flags, gaps);
    const held = await this.cryptoHoldingsService.getHoldings(workspaceId, currency);
    const crypto = cryptoSource(held);

    const histories = new Map<string, HistoryPoint[]>();
    for (const source of tracked) {
      if (!source.accountId) {
        continue;
      }
      const points = await this.historyService.getAccountHistory(workspaceId, source.accountId);
      histories.set(
        source.id,
        points.map(point => ({
          accountId: source.id,
          snapshotDate: point.date,
          date: point.date,
          amount: point.amount,
          currency: normalizeCurrencyCode(point.currency) || currency,
        })),
      );
    }

    const from =
      range === 'all' ? historyStart(tracked, histories, to) : presetWindowStart(range, to);
    const days = everyDay(from, to);
    const converter = await CurrencyConverter.loadRange(
      this.exchangeRatesService,
      currency,
      [...histories.values()].flat().map(point => point.currency),
      days,
      workspaceId,
    );
    // Before an account's first balance entry, its trades and the daily closes say what it held
    // and what that was worth; where they cannot, the day stays unknown rather than guessed.
    const priced = await this.holdingHistory.accountValuer(
      workspaceId,
      tracked.flatMap(source =>
        source.kind === 'account' && source.accountId ? [source.accountId] : [],
      ),
      currency,
      days,
    );
    const pricedAt = (source: TrackedSource, date: string): number | null =>
      source.kind === 'account' && source.accountId ? priced(source.accountId, date) : null;
    // Null when the day has no rate (or no close): never a 0 passed off as a value.
    const valueAt = (source: TrackedSource, date: string): number | null => {
      if (date === to) {
        return source.liveValue ?? 0;
      }
      const point = latestOnOrBefore(histories.get(source.id), date);
      if (!point) return pricedAt(source, date);
      const value = converter.convert(point.amount, point.currency, date);
      return wasLeftOut(converter, point, value) ? null : value;
    };

    const sources: ReturnsSource[] = [];
    const included: Array<{ source: TrackedSource; startValue: number }> = [];
    for (const source of tracked) {
      const opening = openingValue(source, range, from, histories, valueAt, pricedAt);
      // A balance was entered by then and still no value: its day has no rate.
      const why = histories.get(source.id)?.some(point => point.date <= from)
        ? ('missing_fx' as const)
        : ('opening_value_unknown' as const);
      const blockers = opening === null ? [...new Set([...source.blockers, why])] : source.blockers;
      const row = periodRow(source, opening, from, to);
      const includedInReturn = blockers.length === 0;
      sources.push({
        ...row,
        // A line left out has no return to show: its figures are not whole.
        returnPercent: includedInReturn ? row.returnPercent : null,
        includedInReturn,
        flags: [...blockers, ...source.notes],
      });
      if (opening === null && why === 'opening_value_unknown') {
        flags.push({ code: 'opening_value_unknown', sourceId: source.id });
      }
      if (includedInReturn) {
        included.push({ source, startValue: opening ?? 0 });
      }
    }
    if (crypto) {
      if (crypto.row) sources.push(crypto.row);
      flags.push(...crypto.flags);
    }
    // Built first: a day inside the window may be the only one with no rate.
    const series = buildSeries(
      included.map(entry => entry.source),
      days,
      valueAt,
    );
    const unpricedRates = priced.missing();
    const noRate = new Set([...converter.missing, ...unpricedRates.map(gap => gap.currency)]);
    for (const code of noRate) {
      flags.push({ code: 'missing_fx', detail: code });
    }

    // A line left out for want of a rate: the lines that are left are not the portfolio.
    const unrated =
      noRate.size > 0 || tracked.some(source => source.blockers.includes('missing_fx'));
    // No line in the return: nothing measured, not a portfolio worth 0 (#1377).
    const unmeasured = unrated || included.length === 0;
    const summary = unmeasured ? UNKNOWN_SUMMARY : summarize(included, from, to, flags);

    return {
      range,
      from,
      to,
      days: days.length - 1,
      currency,
      summary,
      series: unmeasured ? [] : series,
      sources,
      flags: dedupe(flags),
      missing: earliestMissing(
        gaps,
        [...(held.missing ?? []), ...(held.waiting ?? [])],
        converter.missingFrom,
        unpricedRates,
      ),
    };
  }

  /** Investment accounts and the metals line, with their flows valued and checked. */
  private async loadTracked(
    workspaceId: string,
    currency: string,
    today: string,
    flags: ReturnsFlag[],
    gaps: MissingRate[],
  ): Promise<TrackedSource[]> {
    const accounts = await this.investmentsService.listAccounts(workspaceId);
    const { flows, missing } = await this.flowsService.valueFlows(
      workspaceId,
      await this.flowsService.loadFlows(
        workspaceId,
        accounts.map(account => account.id),
      ),
      currency,
    );
    // Accounts whose money moves are linked bank rows: their trades say only what was bought.
    const linked = new Set(
      flows.filter(flow => flow.kind !== 'income' && !flow.fromTrades).map(flow => flow.accountId),
    );
    const traded = await this.flowsService.valueFlows(
      workspaceId,
      await this.flowsService.tradeFlows(workspaceId, [...linked]),
      currency,
    );
    for (const code of [...missing, ...traded.missing]) {
      flags.push({ code: 'missing_fx', detail: code });
    }
    gaps.push(...unratedFlows([...flows, ...traded.flows]));

    const tracked: TrackedSource[] = accounts.map(account => {
      const own = flows.filter(flow => flow.accountId === account.id);
      const tradeMoves = linked.has(account.id)
        ? traded.flows.filter(flow => flow.accountId === account.id)
        : undefined;
      const blockers: ReturnsFlagCode[] = [];
      // A contribution or withdrawal with no rate: what went in is unknown.
      if (own.some(flow => flow.unrated)) blockers.push('missing_fx');
      if ((account.value ?? 0) > 0 && !own.some(flow => flow.kind === 'contribution')) {
        blockers.push('no_contributions');
        flags.push({ code: 'no_contributions', sourceId: account.id });
      }
      const unrated = [
        ...new Set(account.holdings.filter(h => h.noRate).map(h => h.priceCurrency)),
      ];
      if (unrated.length > 0) {
        // Its value leaves them out while the money paid in does not: no honest return.
        blockers.push('missing_fx');
        flags.push({ code: 'missing_fx', sourceId: account.id, detail: unrated.join(', ') });
        gaps.push(...unrated.map(code => ({ currency: code, firstDay: today })));
      }
      const notes = priceNotes(account.holdings, account.id, today, flags);
      return {
        kind: 'account',
        id: account.id,
        name: account.name,
        accountId: account.id,
        liveValue: account.value,
        flows: own,
        tradeMoves,
        blockers: [...new Set(blockers)],
        notes,
      };
    });

    const summary = await this.metalsService.getSummary(workspaceId);
    gaps.push(...(summary.missing ?? []));
    const metals = metalsSource(summary, today, flags);
    if (metals) {
      tracked.push(metals);
    }
    return tracked;
  }
}
