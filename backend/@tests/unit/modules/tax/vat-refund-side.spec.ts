import { TransactionType } from '@/entities/transaction.entity';
import { datevTaxKey } from '@/modules/datev/datev-tax-key';
import { buildUstva } from '@/modules/tax/ustva/ustva-form';
import { rowOf } from '@/modules/tax/ustva/ustva.service';

/**
 * A refund sits on the side of the purchase or sale it undoes (#1128): the
 * category's type decides the side, the way the money moved only the sign.
 */
const assessed = (
  id: string,
  transactionType: TransactionType,
  categoryType: 'income' | 'expense',
  net: string,
  tax: string,
) =>
  ({
    id,
    transactionType,
    category: { type: categoryType },
    taxRate: { rate: '19' },
    taxReverseCharge: false,
    taxAmount: tax,
    taxNotionalAmount: tax,
    taxNetAmount: net,
    isPrivate: false,
    ownerMemberId: null,
    payeeId: null,
  }) as never;

// The issue's quarter: a sale of 1,190, a purchase of 595, and the supplier refunds 238 of it.
const sale = assessed('sale', TransactionType.INCOME, 'income', '1000.00', '190.00');
const purchase = assessed('purchase', TransactionType.EXPENSE, 'expense', '500.00', '95.00');
const supplierRefund = assessed('refund', TransactionType.INCOME, 'expense', '200.00', '38.00');
// The mirror: 119 paid back to a customer, filed under the income category of the sale.
const customerRefund = assessed('payback', TransactionType.EXPENSE, 'income', '100.00', '19.00');

const ustvaOf = (rows: never[]) =>
  buildUstva(
    2026,
    rows.map(row => rowOf(row, 1, undefined)),
  );
const kz = (form: ReturnType<typeof buildUstva>, code: string) =>
  form?.fields.find(field => field.kz === code)?.amount;

describe('refunds on the UStVA', () => {
  it("lowers Kz 66 by a supplier's refund instead of adding it to Kz 81", () => {
    const form = ustvaOf([sale, purchase, supplierRefund]);
    expect(kz(form, '81')).toBe(1000);
    expect(kz(form, '66')).toBe(57);
    expect(form?.kz83).toBe(190 - 57);
  });

  it('lowers Kz 81 by money refunded to a customer instead of adding it to Kz 66', () => {
    const form = ustvaOf([sale, purchase, customerRefund]);
    expect(kz(form, '81')).toBe(900);
    expect(kz(form, '66')).toBe(95);
    expect(form?.kz83).toBe(171 - 95);
  });

  it('still declares a reverse-charged refund on its own side, the two entries cancelling', () => {
    const refund = {
      ...(assessed('rc', TransactionType.INCOME, 'expense', '500.00', '0.00') as object),
      taxReverseCharge: true,
      taxNotionalAmount: '95.00',
    } as never;
    const form = buildUstva(2026, [{ ...rowOf(refund, 1, undefined), supplyType: 'services' }]);
    expect(kz(form, '46')).toBe(-500);
    expect(kz(form, '47')).toBe(-95);
    expect(kz(form, '67')).toBe(-95);
    expect(form?.kz83).toBe(0);
  });
});

// The supplier's refund, made private by its owner: it sits in `Private` (of its own type, income).
const privateRefund = {
  ...(supplierRefund as object),
  isPrivate: true,
  category: { type: 'income' },
  privateCategory: { type: 'expense' },
} as never;

describe('private refunds', () => {
  it('stay on the side of the category they had before going private', () => {
    const form = ustvaOf([sale, purchase, privateRefund]);
    expect(kz(form, '81')).toBe(1000);
    expect(kz(form, '66')).toBe(57);
    expect(datevTaxKey(privateRefund, '03', '4210', [])).toBe('401');
  });
});

describe('refunds in the DATEV export', () => {
  const key = (row: never) => datevTaxKey(row, '03', '4210', []);

  it("gives a supplier's refund the input-tax key of the purchase it undoes", () => {
    expect(key(purchase)).toBe('401');
    expect(key(supplierRefund)).toBe('401');
  });

  it('gives money refunded to a customer the output-tax key of the sale', () => {
    expect(key(sale)).toBe('101');
    expect(key(customerRefund)).toBe('101');
  });
});
