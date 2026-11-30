import type { Category } from '../../entities/category.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { vatSideOf } from './rule-direction';

type Sided = Pick<Transaction, 'transactionType' | 'isPrivate'> & {
  category?: Pick<Category, 'type'> | null;
  privateCategory?: Pick<Category, 'type'> | null;
};

type Assessed = Sided &
  Pick<Transaction, 'taxReverseCharge' | 'taxAmount' | 'taxNotionalAmount' | 'taxNetAmount'>;

/**
 * The VAT side of a stored row (see `vatSideOf`). A private row sits in the
 * workspace's `Private` category of its own type, which would put a refund
 * back on the wrong side: it counts by the category it had before, so callers
 * read it before redacting the row.
 */
export function vatSideOfRow(row: Sided): { sale: boolean; sign: 1 | -1 } {
  const category = row.isPrivate && row.privateCategory ? row.privateCategory : row.category;
  return vatSideOf(row.transactionType, category?.type);
}

/**
 * What a row puts on a VAT return, in its own currency: the tax (the notional
 * figure under reverse charge, where nothing was charged) and the net, both
 * signed for the side its category puts it on, so a refund takes from the
 * side of the purchase or sale it undoes.
 */
export function vatFiguresOf(transaction: Assessed) {
  const reverseCharge = transaction.taxReverseCharge === true;
  const { sale, sign } = vatSideOfRow(transaction);
  const tax = Number((reverseCharge ? transaction.taxNotionalAmount : transaction.taxAmount) ?? 0);
  return {
    reverseCharge,
    sale,
    tax: sign * tax,
    net: sign * Number(transaction.taxNetAmount ?? 0),
  };
}
