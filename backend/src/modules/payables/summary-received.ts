import type { Repository } from 'typeorm';
import { PayableStatus } from '../../entities/payable.entity';
import type { PayablePayment } from '../../entities/payable-payment.entity';
import { invoiceOwedBack } from './payable-credits';
import { roundFor } from './payable-money';
import { parsePayableDate } from './payable-query.util';
import type { summaryRates } from './summary-rates';
import type { UnbookedPaymentsService } from './unbooked-payments.service';

type Convert = (
  amount: number,
  currency: string | null | undefined,
  day?: Date,
) => Promise<number | null>;
type Payment = Pick<PayablePayment, 'payableId' | 'amount' | 'paidOn'>;

/** Every bill's payments, oldest first: one query for the whole summary. */
export async function paymentsByPayable(
  payments: Pick<Repository<PayablePayment>, 'find'>,
  workspaceId: string,
): Promise<Map<string, Payment[]>> {
  const rows = await payments.find({
    where: { workspaceId },
    select: { payableId: true, amount: true, paidOn: true },
    order: { paidOn: 'ASC' },
  });
  const byPayable = new Map<string, Payment[]>();
  for (const row of rows) {
    byPayable.set(row.payableId, [...(byPayable.get(row.payableId) ?? []), row]);
  }
  return byPayable;
}

/**
 * What a bill brought in, in the workspace currency: each payment at the rate of the day it was
 * paid, oldest first, up to `received`. What no payment covers (a bill set paid by hand) is at the
 * day it was marked paid, else its last payment's: never the day the bill was last edited.
 */
export async function receivedInWorkspace(
  convert: Convert,
  bill: { currency?: string | null; paidAt?: Date | string | null; updatedAt?: Date | string },
  received: number,
  payments: Payment[] = [],
): Promise<number | null> {
  let left = received;
  let total: number | null = 0;
  const add = (part: number | null) => {
    total = total === null || part === null ? null : total + part;
  };
  for (const payment of payments) {
    const part = Math.min(Number(payment.amount), left);
    if (part <= 0) {
      break;
    }
    left -= part;
    add(await convert(part, bill.currency, parsePayableDate(payment.paidOn) ?? undefined));
  }
  if (roundFor(bill, left) > 0) {
    const day = bill.paidAt ?? payments.at(-1)?.paidOn ?? bill.updatedAt;
    add(await convert(left, bill.currency, parsePayableDate(day) ?? undefined));
  }
  return total;
}

/**
 * The summary's Paid card, its "not in an account yet" and what came in past what the bills
 * now ask for (on receivables, owed back to clients), bill by bill. Each part is converted at
 * the same rate as what the bill brought in: never larger than it.
 */
export async function receivedTotals(
  rates: ReturnType<typeof summaryRates>,
  payments: Pick<Repository<PayablePayment>, 'find'>,
  unbookedPayments:
    | (Pick<UnbookedPaymentsService, 'unbookedByPayable'> &
        Partial<Pick<UnbookedPaymentsService, 'manager'>>)
    | undefined,
  workspaceId: string,
) {
  const [unbooked, byPayable, invoiceOwed] = await Promise.all([
    unbookedPayments?.unbookedByPayable(workspaceId) ?? new Map<string, number>(),
    paymentsByPayable(payments, workspaceId),
    unbookedPayments?.manager
      ? invoiceOwedBack(unbookedPayments.manager, workspaceId)
      : new Map<string, number>(),
  ]);
  const paidTotal = rates.sum();
  const unbookedTotal = rates.sum();
  const overpaidTotal = rates.sum();
  let paidTotalCount = 0;
  let unbookedCount = 0;
  return {
    async add(
      bill: Parameters<typeof receivedInWorkspace>[1] & {
        id: string;
        amount: number | string;
        status: PayableStatus;
      },
      received: number,
    ): Promise<void> {
      const inWorkspace = await receivedInWorkspace(
        rates.convert,
        bill,
        received,
        byPayable.get(bill.id),
      );
      paidTotal.add(inWorkspace);
      paidTotalCount += 1;
      const notBooked = unbooked.get(bill.id) ?? 0;
      if (notBooked > 0) {
        unbookedTotal.add(inWorkspace === null ? null : (inWorkspace * notBooked) / received);
        unbookedCount += 1;
      }
      // Only a bill paid in full owes anything back: a part-paid one still asks for money. An
      // invoiced receivable owes back what its invoice page says (an edit to the receivable
      // promises nothing back by itself); any other bill lowered after its payments, the rest.
      const overpaid =
        bill.status === PayableStatus.PAID
          ? (invoiceOwed.get(bill.id) ?? roundFor(bill, received - Number(bill.amount)))
          : 0;
      if (overpaid > 0) {
        overpaidTotal.add(inWorkspace === null ? null : (inWorkspace * overpaid) / received);
      }
    },
    value: () => ({
      paidTotal: paidTotal.value(),
      paidTotalCount,
      unbookedTotal: unbookedTotal.value(),
      unbookedCount,
      overpaidTotal: overpaidTotal.value(),
    }),
  };
}
