import { Schema } from 'effect';
import {
  AddPayablePaymentBody,
  ApplyReceiptSplitBody,
  ConvertDroppedSampleTransactionInput,
  CreateManualExpenseBody,
  ReceiptParsedDataInput,
  SplitPartInput,
  UpdateTransactionBody,
} from '@/contracts';
import { MAX_AMOUNT, toMinor } from '@/contracts/money/minor';

const decode = <S extends Schema.Top & Schema.Codec<unknown, unknown, never, never>>(
  schema: S,
  value: unknown,
) => Schema.decodeUnknownSync(schema)(value);

const JUST_OVER = MAX_AMOUNT + 0.01;
const manualExpense = (amount: string) => ({
  amount,
  merchant: 'Huge Example Shop',
  categoryId: 'category-1',
  date: '2026-02-20',
});

describe('the largest amount a request may carry (#1725)', () => {
  it('is one toMinor converts without throwing in every currency, exactly up to three decimals', () => {
    // CLF has the finest scale (four decimals), KWD three, JPY is counted in hundredths.
    for (const currency of ['CLF', 'UYW', 'KWD', 'EUR', 'JPY']) {
      expect(() => toMinor(MAX_AMOUNT + 0.9999, currency)).not.toThrow();
      expect(() => toMinor(-MAX_AMOUNT - 0.9999, currency)).not.toThrow();
    }
    expect(toMinor(MAX_AMOUNT, 'CLF')).toBe(MAX_AMOUNT * 10_000);
    expect(toMinor(MAX_AMOUNT + 0.999, 'KWD')).toBe(MAX_AMOUNT * 1000 + 999);
  });

  it('lets a transaction edit at the limit through and refuses one just over it', () => {
    expect(decode(UpdateTransactionBody, { amount: MAX_AMOUNT }).amount).toBe(MAX_AMOUNT);
    expect(decode(UpdateTransactionBody, { debit: -MAX_AMOUNT }).debit).toBe(-MAX_AMOUNT);
    expect(() => decode(UpdateTransactionBody, { amount: JUST_OVER })).toThrow(
      'The amount is too large',
    );
    expect(() => decode(UpdateTransactionBody, { credit: -JUST_OVER })).toThrow(
      'The amount is too large',
    );
  });

  it('reads a typed manual amount with a dot or a comma, and leaves text that is no number to the service', () => {
    expect(decode(CreateManualExpenseBody, manualExpense('900000000000')).amount).toBe(
      '900000000000',
    );
    expect(decode(CreateManualExpenseBody, manualExpense('900000000000,00')).amount).toBe(
      '900000000000,00',
    );
    expect(() => decode(CreateManualExpenseBody, manualExpense('900000000000.01'))).toThrow(
      'The amount is too large',
    );
    expect(() => decode(CreateManualExpenseBody, manualExpense('99999999999999999'))).toThrow(
      'The amount is too large',
    );
    expect(decode(CreateManualExpenseBody, manualExpense('twelve')).amount).toBe('twelve');
  });

  it('holds for split parts and bill payments too', () => {
    expect(decode(SplitPartInput, { amount: MAX_AMOUNT }).amount).toBe(MAX_AMOUNT);
    expect(() => decode(SplitPartInput, { amount: JUST_OVER })).toThrow('The amount is too large');
    expect(decode(AddPayablePaymentBody, { amount: String(MAX_AMOUNT) }).amount).toBe(MAX_AMOUNT);
    expect(() => decode(AddPayablePaymentBody, { amount: String(JUST_OVER) })).toThrow(
      'The amount is too large',
    );
  });

  it('holds for receipts and a dropped statement row booked by hand', () => {
    expect(decode(ReceiptParsedDataInput, { amount: MAX_AMOUNT, tax: MAX_AMOUNT }).amount).toBe(
      MAX_AMOUNT,
    );
    expect(() => decode(ReceiptParsedDataInput, { amount: JUST_OVER })).toThrow(
      'The amount is too large',
    );
    expect(() => decode(ReceiptParsedDataInput, { tax: JUST_OVER })).toThrow(
      'The amount is too large',
    );
    expect(() =>
      decode(ReceiptParsedDataInput, {
        lineItems: [{ description: 'Wireless Buds', amount: JUST_OVER }],
      }),
    ).toThrow('The amount is too large');
    expect(() =>
      decode(ApplyReceiptSplitBody, { items: [{ description: 'Wireless Buds', amount: JUST_OVER }] }),
    ).toThrow('The amount is too large');
    const row = { transactionDate: '2026-02-20' };
    expect(decode(ConvertDroppedSampleTransactionInput, { ...row, debit: MAX_AMOUNT }).debit).toBe(
      MAX_AMOUNT,
    );
    expect(() => decode(ConvertDroppedSampleTransactionInput, { ...row, credit: JUST_OVER })).toThrow(
      'The amount is too large',
    );
  });
});
