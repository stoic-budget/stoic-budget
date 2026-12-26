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
import { minorFromDecimal } from '@/contracts/money/amount';
import { fromMinor, MAX_AMOUNT, toMinor } from '@/contracts/money/minor';

const decode = <S extends Schema.Top & Schema.Codec<unknown, unknown, never, never>>(
  schema: S,
  value: unknown,
) => Schema.decodeUnknownSync(schema)(value);

const JUST_OVER = MAX_AMOUNT + 0.01;
const AT_LIMIT = String(MAX_AMOUNT);
const manualExpense = (amount: string) => ({
  amount,
  merchant: 'Huge Example Shop',
  categoryId: 'category-1',
  date: '2026-02-20',
});

describe('the largest amount a request may carry (#1725)', () => {
  it('is one toMinor counts exactly, to the last minor unit, in every currency', () => {
    // CLF has the finest scale (four decimals), KWD three, JPY is counted in hundredths.
    for (const currency of ['CLF', 'UYW', 'KWD', 'EUR', 'JPY']) {
      expect(() => toMinor(MAX_AMOUNT, currency)).not.toThrow();
      expect(() => toMinor(-MAX_AMOUNT, currency)).not.toThrow();
    }
    expect(toMinor(MAX_AMOUNT + 0.999, 'KWD')).toBe(MAX_AMOUNT * 1000 + 999);
  });

  it('round-trips four-decimal CLF amounts up to the limit exactly', () => {
    // Read digit by digit (minorFromDecimal) against through a double (toMinor), across the upper
    // half: with the limit at 500 or 900 billion thousands of these come out one unit off.
    const wrong: string[] = [];
    const steps = 20_000;
    for (let step = 0; step < steps; step++) {
      const whole = Math.floor(MAX_AMOUNT / 2 + ((MAX_AMOUNT / 2 - 1) * step) / steps);
      const text = `${whole}.${String((step * 7547 + 13) % 10_000).padStart(4, '0')}`;
      const minor = minorFromDecimal(text, 4);
      if (toMinor(Number(text), 'CLF') !== minor || toMinor(-Number(text), 'CLF') !== -minor) {
        wrong.push(text);
      }
    }
    expect(wrong).toEqual([]);
    const atLimit = `${MAX_AMOUNT - 1}.9999`;
    expect(fromMinor(toMinor(atLimit, 'CLF'), 'CLF')).toBe(Number(atLimit));
    expect(toMinor(atLimit, 'CLF')).toBe(minorFromDecimal(atLimit, 4));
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
    expect(decode(CreateManualExpenseBody, manualExpense(AT_LIMIT)).amount).toBe(AT_LIMIT);
    expect(decode(CreateManualExpenseBody, manualExpense(`${AT_LIMIT},00`)).amount).toBe(
      `${AT_LIMIT},00`,
    );
    expect(() => decode(CreateManualExpenseBody, manualExpense(`${AT_LIMIT}.01`))).toThrow(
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
