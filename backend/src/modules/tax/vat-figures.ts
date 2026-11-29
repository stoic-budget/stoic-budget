import type { Category } from '../../entities/category.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { vatSideOf } from './rule-direction';

type Assessed = Pick<
  Transaction,
  'transactionType' | 'taxReverseCharge' | 'taxAmount' | 'taxNotionalAmount' | 'taxNetAmount'
> & { category?: Pick<Category, 'type'> | null };

/**
 * What a row puts on a VAT return, in its own currency: the tax (the notional
 * figure under reverse charge, where nothing was charged) and the net, both
 * signed for the side its category puts it on (see `vatSideOf`), so a refund
 * takes from the side of the purchase or sale it undoes.
 */
export function vatFiguresOf(transaction: Assessed) {
  const reverseCharge = transaction.taxReverseCharge === true;
  const { sale, sign } = vatSideOf(transaction.transactionType, transaction.category?.type);
  const tax = Number((reverseCharge ? transaction.taxNotionalAmount : transaction.taxAmount) ?? 0);
  return {
    reverseCharge,
    sale,
    tax: sign * tax,
    net: sign * Number(transaction.taxNetAmount ?? 0),
  };
}
