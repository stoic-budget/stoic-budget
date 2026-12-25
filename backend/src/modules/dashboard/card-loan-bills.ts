import { type EntityManager, In, MoreThanOrEqual } from 'typeorm';
import { localDay } from '../../common/recurrence/date-only';
import { Payable } from '../../entities/payable.entity';
import { Transaction } from '../../entities/transaction.entity';
import { SPENDABLE_WALLET_TYPES, Wallet } from '../../entities/wallet.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { type RealBalance, realBalances, realProjection } from '../loans/loan-real-balance';
import { amountsByDate, reminderRule } from '../loans/loan-reminder-series';
import {
  type LoanSchedule,
  loanSchedules,
  type SeriesToProject,
  withSchedule,
} from './commitment-projections';

/** What a bill takes from the starting money, given its occurrence date and the amount it asks for. */
export type SpendableShare = (bill: Payable, occurrenceDate: unknown, amount: number) => number;

/**
 * The series to project, each loan's with its schedule (#1123), and what each
 * open or coming bill takes from the starting money. A bill of a loan whose
 * account is in that money already (an active credit card, or one of the
 * accounts the caller starts from, `inOpening`) moves money from one counted
 * account to another: its debt is in the opening balance, so counting the
 * payment takes it twice (#1119). Only its interest part, from the loan's
 * schedule, leaves; with no terms left (reminders off, terms deleted) there
 * is no interest to tell, so it takes nothing. Every other bill, a loan
 * account's or a card the starting money leaves out, takes its whole amount.
 * A loan with terms and no bill series (its reminders are off) is owed all
 * the same: its schedule is projected as the series would be, following what
 * the account really owes (#1812). An archived loan account is left out.
 * One read of the terms serves the open bills and the series.
 */
export async function loanBills(
  manager: EntityManager,
  workspaceId: string,
  bills: {
    open: readonly Payable[];
    newest: readonly Payable[];
    today: Date;
    rates: ExchangeRatesService;
  },
  inOpening?: ReadonlySet<string> | null,
): Promise<{ series: SeriesToProject[]; shareOf: SpendableShare }> {
  const schedules = await loanSchedules(manager, workspaceId, null);
  const loanIds = [
    ...new Set([
      ...[...bills.open, ...bills.newest].flatMap(bill => bill.loanWalletId ?? []),
      ...schedules.keys(),
    ]),
  ];
  if (loanIds.length === 0) {
    return {
      series: bills.newest.map(newest => ({ newest })),
      shareOf: (_b, _d, amount) => amount,
    };
  }
  const billed = new Set(bills.newest.flatMap(bill => bill.loanWalletId ?? []));
  const unbilled = [...schedules.entries()]
    .filter(([walletId, loan]) => !billed.has(walletId) && loan.wallet?.isActive)
    .map(([walletId]) => walletId);
  const unbilledWallets = unbilled.map(walletId => schedules.get(walletId)?.wallet as Wallet);
  const [accounts, taken, real] = await Promise.all([
    manager.getRepository(Wallet).find({
      where: { workspaceId, id: In(loanIds) },
      select: { id: true, type: true, isActive: true },
    }),
    takenDays(manager, workspaceId, unbilled, localDay(bills.today)),
    realBalances(manager.getRepository(Transaction), bills.rates, workspaceId, unbilledWallets),
  ]);
  const counted = new Set(
    accounts
      .filter(account =>
        inOpening
          ? inOpening.has(account.id)
          : account.isActive && SPENDABLE_WALLET_TYPES.includes(account.type),
      )
      .map(account => account.id),
  );
  const shareOf: SpendableShare = (bill, occurrenceDate, amount) => {
    if (!(bill.loanWalletId && counted.has(bill.loanWalletId))) return amount;
    const interest = schedules.get(bill.loanWalletId)?.interest;
    return Math.min(amount, interest?.get(String(occurrenceDate ?? '').slice(0, 10)) ?? 0);
  };
  const scheduled = unbilled.flatMap(walletId => {
    const loan = schedules.get(walletId) as LoanSchedule;
    const days = { taken: taken.get(walletId), today: bills.today };
    return scheduleSeries(workspaceId, walletId, loan, days, real.get(walletId));
  });
  return {
    series: [...bills.newest.map(newest => withSchedule(newest, schedules)), ...scheduled],
    shareOf,
  };
}

/**
 * The payment days, from today on, that already have a bill of the loan,
 * whatever became of it: one paid early, skipped or still open stands for
 * that payment, and projecting the schedule there as well takes it twice.
 */
async function takenDays(
  manager: EntityManager,
  workspaceId: string,
  walletIds: readonly string[],
  today: string,
): Promise<Map<string, Set<string>>> {
  const taken = new Map<string, Set<string>>();
  if (walletIds.length === 0) return taken;
  const rows = await manager.getRepository(Payable).find({
    where: {
      workspaceId,
      loanWalletId: In([...walletIds]),
      occurrenceDate: MoreThanOrEqual(today),
    },
    select: { id: true, loanWalletId: true, occurrenceDate: true },
    withDeleted: true,
  });
  for (const row of rows) {
    if (!(row.loanWalletId && row.occurrenceDate)) continue;
    const days = taken.get(row.loanWalletId) ?? new Set<string>();
    days.add(String(row.occurrenceDate).slice(0, 10));
    taken.set(row.loanWalletId, days);
  }
  return taken;
}

/**
 * A loan with no bills as the series its reminders would make: the same rule
 * (`reminderRule`), named after the account, asking on each date what the
 * schedule asks. With a real balance it follows what is really owed, as the
 * loan card does: the payments of the card's projection, which add up to that
 * debt with its interest, and nothing once it is paid. A day with a bill
 * already asks for nothing here. It starts after yesterday, so a payment due
 * today is still owed and it makes no bill it missed.
 */
function scheduleSeries(
  workspaceId: string,
  walletId: string,
  loan: LoanSchedule,
  days: { taken: ReadonlySet<string> | undefined; today: Date },
  real: RealBalance | undefined,
): SeriesToProject[] {
  const wallet = loan.wallet;
  const { today } = days;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const left = owedSchedule(loan, { today: localDay(today), yesterday: localDay(yesterday) }, real);
  if (!wallet || left.rows.length === 0) return [];
  const newest = {
    id: walletId,
    workspaceId,
    vendor: wallet.name,
    currency: wallet.currency,
    amount: '0',
    baseAmount: null,
    occurrenceDate: localDay(yesterday),
    catchUpOnce: false,
    recurrence: reminderRule(left.rows, loan.paymentDay),
    loanWalletId: walletId,
  } as unknown as Payable;
  const schedule = new Map([...left.amounts].filter(([date]) => !days.taken?.has(date)));
  return [{ newest, schedule }];
}

/**
 * The payment dates still to come and what each asks: the plan's, with no
 * real balance to go by; with one, what is left to pay from what is owed
 * today (`realProjection`, as the card), today's payment date still to come.
 * Ahead of plan in "reduce payment" mode its payments are lower than the
 * plan's; behind plan they are higher, to finish on the plan's last date.
 */
function owedSchedule(
  loan: LoanSchedule,
  days: { today: string; yesterday: string },
  real: RealBalance | undefined,
): Pick<LoanSchedule, 'rows' | 'amounts'> {
  if (!real?.hasActual) return loan;
  const projection = realProjection(loan.input, days.today, real, days.yesterday);
  if (!projection) return { rows: [], amounts: new Map() };
  return { rows: projection.rows, amounts: amountsByDate(projection.rows, loan.wallet?.currency) };
}
