import { BadRequestException } from '@nestjs/common';
import { Schema } from 'effect';
import { assertAmountsWithinLimit } from '@/common/utils/currency-amount-fit.util';
import {
  AddPayablePaymentBody,
  ApplyReceiptSplitBody,
  ConvertDroppedSampleTransactionInput,
  CreateManualExpenseBody,
  ReceiptParsedDataInput,
  SplitPartInput,
  UpdateTransactionBody,
} from '@/contracts';
import { amountScaleOf } from '@/contracts/common/currency-minor-units';
import { minorFromDecimal } from '@/contracts/money/amount';
import { fromMinor, MAX_AMOUNT, maxAmountFor, toMinor } from '@/contracts/money/minor';
import type { Receipt } from '@/entities/receipt.entity';
import {
  receiptTransactionFields,
  withReceiptEdits,
} from '@/modules/receipts/helpers/receipt-transaction-fields';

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

/** Texts in the currency's amount scale, across the upper half of `limit`, that `toMinor` reads wrong. */
function misread(limit: number, currency: string): string[] {
  const scale = amountScaleOf(currency);
  const wrong: string[] = [];
  const steps = 20_000;
  for (let step = 0; step < steps; step++) {
    const whole = Math.floor(limit / 2 + ((limit / 2 - 1) * step) / steps);
    const fraction = String((step * 7547 + 13) % 10 ** scale).padStart(scale, '0');
    const text = `${whole}.${fraction}`;
    const minor = minorFromDecimal(text, scale);
    const read = (value: number) => {
      try {
        return toMinor(value, currency);
      } catch {
        return Number.NaN;
      }
    };
    if (read(Number(text)) !== minor || read(-Number(text)) !== -minor) {
      wrong.push(text);
    }
  }
  return wrong;
}

/** Each amount scale's limit; JPY has no decimals but is counted in hundredths (#1216). */
const BUCKETS = [
  { currency: 'JPY', limit: 9_000_000_000_000 },
  { currency: 'EUR', limit: 9_000_000_000_000 },
  { currency: 'KWD', limit: 4_000_000_000_000 },
  { currency: 'CLF', limit: 250_000_000_000 },
  { currency: 'UYW', limit: 250_000_000_000 },
];

describe('the largest amount a request may carry (#1725)', () => {
  it.each(BUCKETS)('$currency: toMinor reads typed amounts exactly up to $limit', ({
    currency,
    limit,
  }) => {
    const scale = amountScaleOf(currency);
    expect(maxAmountFor(currency)).toBe(limit);
    expect(misread(limit, currency)).toEqual([]);
    const atLimit = `${limit - 1}.${'9'.repeat(scale)}`;
    expect(toMinor(atLimit, currency)).toBe(minorFromDecimal(atLimit, scale));
    expect(fromMinor(toMinor(atLimit, currency), currency)).toBe(Number(atLimit));
    expect(toMinor(-limit, currency)).toBe(-limit * 10 ** scale);
  });

  it('would misread four-decimal amounts with the limit at 500 billion', () => {
    expect(misread(500_000_000_000, 'CLF').length).toBeGreaterThan(1000);
  });

  it('lets the schemas take the loosest of the limits, and no more', () => {
    expect(MAX_AMOUNT).toBe(Math.max(...BUCKETS.map(bucket => bucket.limit)));
  });

  it.each(BUCKETS)('$currency: takes an amount at its limit and refuses one just over it', ({
    currency,
    limit,
  }) => {
    expect(() => assertAmountsWithinLimit([limit, -limit, null], currency, 'amount')).not.toThrow();
    let refusal: unknown;
    try {
      assertAmountsWithinLimit([limit + 1], currency, 'parts.amount');
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(BadRequestException);
    expect((refusal as BadRequestException).getResponse()).toMatchObject({
      code: 'REQUEST_INVALID',
      issues: ['parts.amount: The amount is too large'],
    });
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

  it('checks a receipt edit in its currency, and the booked row in the currency it is booked in', () => {
    const over = maxAmountFor('CLF') + 1;
    expect(() => withReceiptEdits({ currency: 'CLF' }, { amount: over })).toThrow(
      BadRequestException,
    );
    // A new currency checks the figures already there, not only the typed ones.
    expect(() => withReceiptEdits({ amount: over, currency: 'EUR' }, { currency: 'CLF' })).toThrow(
      BadRequestException,
    );
    expect(withReceiptEdits({ currency: 'EUR' }, { amount: over }).amount).toBe(over);
    const receipt = { parsedData: { amount: over }, subject: 'Wireless Buds' } as Receipt;
    expect(() => receiptTransactionFields(receipt, 'workspace-1', 'CLF')).toThrow(
      BadRequestException,
    );
    expect(receiptTransactionFields(receipt, 'workspace-1', 'EUR').amount).toBe(over);
  });
});
