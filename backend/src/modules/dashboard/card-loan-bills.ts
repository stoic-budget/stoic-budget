import { type EntityManager, In } from 'typeorm';
import type { Payable } from '../../entities/payable.entity';
import { SPENDABLE_WALLET_TYPES, Wallet } from '../../entities/wallet.entity';
import { loanSchedules, type SeriesToProject, withSchedule } from './commitment-projections';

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
 * One read of the terms serves the open bills and the series.
 */
export async function loanBills(
  manager: EntityManager,
  workspaceId: string,
  bills: { open: readonly Payable[]; newest: readonly Payable[] },
  inOpening?: ReadonlySet<string> | null,
): Promise<{ series: SeriesToProject[]; shareOf: SpendableShare }> {
  const loanIds = [
    ...new Set([...bills.open, ...bills.newest].flatMap(bill => bill.loanWalletId ?? [])),
  ];
  if (loanIds.length === 0) {
    return {
      series: bills.newest.map(newest => ({ newest })),
      shareOf: (_b, _d, amount) => amount,
    };
  }
  const [schedules, accounts] = await Promise.all([
    loanSchedules(manager, workspaceId, loanIds),
    manager.getRepository(Wallet).find({
      where: { workspaceId, id: In(loanIds) },
      select: { id: true, type: true, isActive: true },
    }),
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
  return { series: bills.newest.map(newest => withSchedule(newest, schedules)), shareOf };
}
