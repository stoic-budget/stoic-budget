import type { Repository } from 'typeorm';
import { noteLeftOutRate } from '../../common/utils/currency.util';
import { roundToScale } from '../../common/utils/money.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { Transaction } from '../../entities/transaction.entity';
import type { WalletType } from '../../entities/wallet.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { totalHeld } from './opening-balance';

type DayConverter = ((amount: string, currency: string, day: string) => number) & {
  missing: string[];
};

/**
 * What is held, per currency, at today's rate in `target`, rounded once. A currency without a rate
 * is left out and named by the converter, as the net worth page does, not counted at face value.
 */
export async function convertHeld(
  dayConverter: (
    target: string,
    rows: Array<{ currency: string; day: string }>,
    workspaceId: string,
  ) => Promise<DayConverter>,
  held: Array<{ currency: string; balance: string; unrated?: boolean }>,
  target: string,
  workspaceId: string,
  today: string,
): Promise<{ total: number; leftOut: string[] }> {
  // A balance that nets to float noise is nothing held: it needs no rate and is never "left out".
  const counted = held.filter(row => !row.unrated && Math.abs(Number(row.balance)) > 1e-9);
  // An account with a row that had no rate on its day has no balance: its currency is left out.
  const unrated = held.filter(row => row.unrated).map(row => row.currency);
  // The page names it like any other currency left out.
  for (const currency of unrated) noteLeftOutRate(currency);
  const convert = await dayConverter(
    target,
    counted.map(row => ({ currency: row.currency, day: today })),
    workspaceId,
  );
  const total = roundToScale(
    counted.reduce((sum, row) => sum + convert(row.balance, row.currency, today), 0),
    target,
  );
  return { total, leftOut: [...new Set([...convert.missing, ...unrated])].sort() };
}

/** Every account, bank and row no account holds, or only the `walletTypes` accounts, in `target`, at today's rate. */
export async function heldTotalIn(
  deps: {
    transactions: Repository<Transaction>;
    exchangeRates: ExchangeRatesService;
    dayConverter: Parameters<typeof convertHeld>[0];
  },
  workspaceId: string,
  target: string,
  walletTypes?: readonly WalletType[],
): Promise<{ total: number; leftOut: string[] }> {
  const held = await totalHeld(deps.transactions, deps.exchangeRates, workspaceId, walletTypes);
  const today = await clockToday(deps.transactions, workspaceId);
  return convertHeld(deps.dayConverter, held, target, workspaceId, today);
}
