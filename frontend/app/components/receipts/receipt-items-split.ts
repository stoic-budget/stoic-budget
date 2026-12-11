import { checkSplit } from '@/app/lib/contracts/money/split';
import type { EditableReceiptParsedData } from './receipt-types';

/**
 * How far a receipt's items are from its amount, like the remainder in an itemization: matched
 * within one minor unit of the currency (a cent, a fils, a whole yen), as the split dialog counts
 * it. Null while there are no items or no amount to compare them with.
 */
export function receiptItemsSplit(
  value: Pick<EditableReceiptParsedData, 'amount' | 'currency' | 'lineItems'>,
): ReturnType<typeof checkSplit> | null {
  if (value.lineItems.length === 0 || value.amount === '' || !(Number(value.amount) > 0)) {
    return null;
  }
  return checkSplit(
    Number(value.amount),
    value.lineItems.map(item => Number(item.amount) || 0),
    value.currency,
  );
}
