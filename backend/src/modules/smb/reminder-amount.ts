import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import type { Invoice } from '../../entities/invoice.entity';
import { type Payable, PayableStatus } from '../../entities/payable.entity';

/**
 * What a reminder asks the client for: what is left on the receivable (a
 * credit note lowers it too), or the invoice total when it has none. Null
 * once the receivable is settled: the stored invoice status stays 'sent'
 * after payment, so it cannot say that.
 */
export async function amountToRemind(
  payables: Repository<Payable>,
  invoice: Invoice,
  workspaceId: string,
): Promise<number | null> {
  if (!invoice.payableId) {
    return Number(invoice.total);
  }
  const owed = await payables.findOne({ where: { id: invoice.payableId, workspaceId } });
  if (!owed) {
    return Number(invoice.total);
  }
  if (owed.status === PayableStatus.PAID || owed.status === PayableStatus.ARCHIVED) {
    return null;
  }
  return roundToScale(Number(owed.amount) - Number(owed.paidAmount ?? 0), owed.currency);
}

/** An amount as a reminder prints it: three digits for a three-decimal currency, else two. */
export const reminderFigure = (amount: number, currency: string): string =>
  `${amount.toFixed(amountScaleOf(currency))} ${currency}`;

/**
 * The reminder's line for a partly paid invoice: the total stays the
 * invoice's, and this says what is left of it. Empty when all of it is open.
 */
export function openSentence(locale: string, due: number, invoice: Invoice): string {
  if (!(due < Number(invoice.total))) {
    return '';
  }
  const amount = reminderFigure(due, invoice.currency);
  return locale === 'ru'
    ? ` Из этой суммы осталось оплатить ${amount}.`
    : ` Of this, ${amount} is still open.`;
}
