import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { LOAN_AMOUNT_LIMIT } from '../../contracts';
import { maxAmountFor } from '../../contracts/money/minor';
import type { Transaction } from '../../entities/transaction.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { walletLedgers } from '../wallets/wallet-ledger';
import { type LoanPlanInput, type Projection, projectSchedule } from './engine/loan-plan';

/** What a debt account really owes, from its opening balance and counted rows. */
export interface RealBalance {
  /** Currencies of rows with no rate on their day: left out, so the owed amount is unknown. */
  unconverted: string[];
  /** False with no opening balance and no rows, or with a row left unconverted. */
  hasActual: boolean;
  owedOn(date: string): number;
}

/** The real balance of each of these debt accounts, read in one query. */
export async function realBalances(
  transactions: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  wallets: ReadonlyArray<{ id: string; currency: string; initialBalance: string | number }>,
): Promise<Map<string, RealBalance>> {
  const ledgers = await walletLedgers(transactions, exchangeRates, workspaceId, [...wallets]);
  return new Map(
    wallets.map(wallet => {
      const ledger = ledgers.get(wallet.id);
      // A debt account keeps its balance below zero: what is owed is its opposite.
      const opening = Number(wallet.initialBalance) || 0;
      const days = ledger?.days ?? [];
      const unconverted = ledger?.unconverted ?? [];
      // A row with no rate leaves the owed amount unknown: no actual line, not a smaller debt.
      const hasActual = !unconverted.length && (opening !== 0 || days.length > 0);
      const owedOn = (date: string) =>
        roundToScale(
          -(opening + days.filter(day => day.date <= date).reduce((s, day) => s + day.net, 0)),
          wallet.currency,
        );
      return [wallet.id, { unconverted, hasActual, owedOn }];
    }),
  );
}

/**
 * What is left to pay from the real balance on `today`; null when nothing is
 * owed, no payment date is left, or the balance is past what a loan can be
 * (no plan to project, and no longer exact in cents). The payment dates up to
 * `pastUntil` count as gone (today's by default); the forecast passes the day
 * before, so a payment due today is still to come.
 */
export function realProjection(
  input: LoanPlanInput,
  today: string,
  real: RealBalance,
  pastUntil = today,
): Projection | null {
  const owed = real.owedOn(today);
  // A real balance past what a loan can be, or its currency counts exactly, is no plan (#1725).
  const ceiling = Math.min(LOAN_AMOUNT_LIMIT, maxAmountFor(input.currency));
  return real.hasActual && owed < ceiling ? projectSchedule(input, pastUntil, owed) : null;
}
