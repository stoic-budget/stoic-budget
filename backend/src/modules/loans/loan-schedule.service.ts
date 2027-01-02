import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  assertAmountsFitCurrency,
  assertAmountsWithinLimit,
} from '../../common/utils/currency-amount-fit.util';
import { roundToScale } from '../../common/utils/money.util';
import type { LoanSchedule, LoanWhatIf, LoanWhatIfBody } from '../../contracts';
import { Transaction } from '../../entities/transaction.entity';
import { todayFor } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { buildSchedule, whatIf } from './engine/loan-plan';
import { type RealBalance, realBalances, realProjection } from './loan-real-balance';
import { LoanTermsService } from './loan-terms.service';

/** The schedule of a debt account, held against what the account really owes. */
@Injectable()
export class LoanScheduleService {
  constructor(
    private readonly loanTerms: LoanTermsService,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    private readonly exchangeRates: ExchangeRatesService,
  ) {}

  async schedule(walletId: string, workspaceId: string, asOf?: string): Promise<LoanSchedule> {
    const today = asOf ?? (await todayFor(this.exchangeRates, workspaceId));
    const { wallet, input } = await this.loanTerms.planOf(walletId, workspaceId);
    const plan = buildSchedule(input);
    const real = (
      await realBalances(this.transactions, this.exchangeRates, workspaceId, [wallet])
    ).get(wallet.id) as RealBalance;
    const { hasActual, owedOn } = real;

    const owedToday = owedOn(today);
    const lastPast = [...plan.rows].reverse().find(row => row.date <= today);
    const plannedToday = lastPast ? lastPast.balance : input.principal;
    const projection = realProjection(input, today, real);

    return {
      currency: wallet.currency,
      startDate: input.startDate,
      principal: input.principal,
      today,
      unconvertedCurrencies: real.unconverted,
      plan: {
        ...plan,
        rows: plan.rows.map(row => ({
          ...row,
          actualBalance: hasActual && row.date <= today ? owedOn(row.date) : null,
        })),
      },
      actual: hasActual
        ? {
            balance: owedToday,
            plannedBalance: plannedToday,
            difference: roundToScale(owedToday - plannedToday, wallet.currency),
          }
        : null,
      projection,
    };
  }

  async whatIf(walletId: string, workspaceId: string, body: LoanWhatIfBody): Promise<LoanWhatIf> {
    const { input } = await this.loanTerms.planOf(walletId, workspaceId);
    const amounts = [
      ...(body.extraPayments ?? []).map(extra => extra.amount),
      body.recurringExtra?.amount,
    ];
    assertAmountsFitCurrency(amounts, input.currency, 'amount');
    assertAmountsWithinLimit(amounts, input.currency, 'amount');
    return whatIf(input, {
      extraPayments: body.extraPayments ?? [],
      recurringExtras: body.recurringExtra ? [body.recurringExtra] : [],
      extraMode: body.mode,
    });
  }
}
