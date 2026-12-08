import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { assertAmountsFitCurrency } from '../../common/utils/currency-amount-fit.util';
import { roundToScale } from '../../common/utils/money.util';
import {
  LOAN_AMOUNT_LIMIT,
  type LoanSchedule,
  type LoanWhatIf,
  type LoanWhatIfBody,
} from '../../contracts';
import { Transaction } from '../../entities/transaction.entity';
import { todayFor } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { walletLedgers } from '../wallets/wallet-ledger';
import { buildSchedule, projectSchedule, whatIf } from './engine/loan-plan';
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
    const ledger = (
      await walletLedgers(this.transactions, this.exchangeRates, workspaceId, [wallet])
    ).get(wallet.id);

    // A debt account keeps its balance below zero: what is owed is its opposite.
    const opening = Number(wallet.initialBalance) || 0;
    const days = ledger?.days ?? [];
    // A row with no rate leaves the owed amount unknown: no actual line, not a smaller debt.
    const hasActual = !ledger?.unconverted.length && (opening !== 0 || days.length > 0);
    const owedOn = (date: string) =>
      roundToScale(
        -(opening + days.filter(day => day.date <= date).reduce((s, day) => s + day.net, 0)),
        wallet.currency,
      );

    const owedToday = owedOn(today);
    const lastPast = [...plan.rows].reverse().find(row => row.date <= today);
    const plannedToday = lastPast ? lastPast.balance : input.principal;
    // A real balance past what a loan can be is no plan to project (and no longer exact in cents).
    const projection =
      hasActual && owedToday < LOAN_AMOUNT_LIMIT ? projectSchedule(input, today, owedToday) : null;

    return {
      currency: wallet.currency,
      startDate: input.startDate,
      principal: input.principal,
      today,
      unconvertedCurrencies: ledger?.unconverted ?? [],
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
    assertAmountsFitCurrency(
      [...(body.extraPayments ?? []).map(extra => extra.amount), body.recurringExtra?.amount],
      input.currency,
      'amount',
    );
    return whatIf(input, {
      extraPayments: body.extraPayments ?? [],
      recurringExtras: body.recurringExtra ? [body.recurringExtra] : [],
      extraMode: body.mode,
    });
  }
}
