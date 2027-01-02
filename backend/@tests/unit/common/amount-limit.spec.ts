import { BadRequestException } from '@nestjs/common';
import { Schema } from 'effect';
import { assertAmountsWithinLimit } from '@/common/utils/currency-amount-fit.util';
import { roundToCurrency } from '@/common/utils/money.util';
import {
  AddPayablePaymentBody,
  ApplyReceiptSplitBody,
  ConvertDroppedSampleTransactionInput,
  CreateManualExpenseBody,
  ReceiptParsedDataInput,
  SplitPartInput,
  UpdateTransactionBody,
} from '@/contracts';
import { amountScaleOf, minorUnitsOf } from '@/contracts/common/currency-minor-units';
import { minorFromDecimal } from '@/contracts/money/amount';
import { AMOUNT_CEILING, fromMinor, maxAmountFor, toMinor } from '@/contracts/money/minor';
import type { Receipt } from '@/entities/receipt.entity';
import {
  receiptTransactionFields,
  withReceiptEdits,
} from '@/modules/receipts/helpers/receipt-transaction-fields';

const decode = <S extends Schema.Top & Schema.Codec<unknown, unknown, never, never>>(
  schema: S,
  value: unknown,
) => Schema.decodeUnknownSync(schema)(value);

/** The largest figure a money column holds, which every schema lets through, and one past it. */
const STORABLE = 9_999_999_999_999.99;
const JUST_OVER = AMOUNT_CEILING;
const AT_LIMIT = String(STORABLE);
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

/**
 * Texts across the upper half of `limit` that an edit or a split stores as another figure: both
 * round through `roundToCurrency`, which keeps 15 significant digits of the minor units.
 */
function reroundedByEdits(limit: number, currency: string): string[] {
  // In the currency's own minor units, which an edit keeps: whole yen, cents, fils.
  const digits = minorUnitsOf(currency);
  const wrong: string[] = [];
  const steps = 20_000;
  for (let step = 0; step < steps; step++) {
    const whole = Math.floor(limit / 2 + ((limit / 2 - 1) * step) / steps);
    const fraction = String((step * 7547 + 13) % 10 ** digits).padStart(digits, '0');
    const text = digits ? `${whole}.${fraction}` : String(whole);
    if (Number(text) > limit) continue;
    if (roundToCurrency(Number(text), currency) !== Number(text)) {
      wrong.push(text);
    }
  }
  return wrong;
}

/**
 * Each amount scale's limit; JPY has no decimals but is counted in hundredths (#1216). A limit
 * keeps the minor units within 15 digits, so edits and splits store the figure too.
 */
const BUCKETS = [
  { currency: 'JPY', limit: 9_000_000_000_000, atLimit: '9000000000000' },
  { currency: 'EUR', limit: 9_000_000_000_000, atLimit: '9000000000000.00' },
  { currency: 'KWD', limit: 999_999_999_999.999, atLimit: '999999999999.999' },
  { currency: 'CLF', limit: 99_999_999_999.9999, atLimit: '99999999999.9999' },
  { currency: 'UYW', limit: 99_999_999_999.9999, atLimit: '99999999999.9999' },
];

describe('the largest amount a request may carry (#1725)', () => {
  it.each(BUCKETS)('$currency: toMinor reads typed amounts exactly up to $atLimit', ({
    currency,
    limit,
    atLimit,
  }) => {
    const scale = amountScaleOf(currency);
    expect(maxAmountFor(currency)).toBe(limit);
    expect(String(limit)).toBe(String(Number(atLimit)));
    expect(misread(limit, currency)).toEqual([]);
    const minor = minorFromDecimal(atLimit, scale);
    expect(toMinor(atLimit, currency)).toBe(minor);
    expect(toMinor(-limit, currency)).toBe(-minor);
    expect(fromMinor(minor, currency)).toBe(limit);
  });

  it.each(BUCKETS)('$currency: an edit or a split stores every figure up to $atLimit as typed', ({
    currency,
    limit,
  }) => {
    expect(reroundedByEdits(limit, currency)).toEqual([]);
    expect(roundToCurrency(limit, currency)).toBe(limit);
    expect(roundToCurrency(-limit, currency)).toBe(-limit);
  });

  it('would misread four-decimal amounts with the limit at 500 billion', () => {
    expect(misread(500_000_000_000, 'CLF').length).toBeGreaterThan(1000);
  });

  it('would let an edit drop a digit with the limits at 4 trillion KWD or 250 billion CLF', () => {
    expect(reroundedByEdits(4_000_000_000_000, 'KWD').length).toBeGreaterThan(1000);
    expect(reroundedByEdits(250_000_000_000, 'CLF').length).toBeGreaterThan(1000);
  });

  it('lets the schemas take what a money column holds, past every currency limit, and no more', () => {
    expect(AMOUNT_CEILING).toBe(10 ** 13);
    expect(AMOUNT_CEILING).toBeGreaterThan(Math.max(...BUCKETS.map(bucket => bucket.limit)));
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
    // Its own code, with the currency and the limit, so every screen can say what the most is.
    expect((refusal as BadRequestException).getResponse()).toMatchObject({
      code: 'AMOUNT_TOO_LARGE',
      message: `The amount is too large: at most ${currency} ${String(limit)}`,
      params: { field: 'parts.amount', currency, max: String(limit) },
      issues: ['parts.amount: The amount is too large'],
    });
  });

  it("leaves a transaction edit's figures to the service, which compares them with the row", () => {
    // A row stored past the limit before it existed sends its figure back on every edit.
    expect(decode(UpdateTransactionBody, { amount: 9_500_000_000_000 }).amount).toBe(
      9_500_000_000_000,
    );
    expect(() => decode(UpdateTransactionBody, { debit: -JUST_OVER })).toThrow(
      'The amount is too large',
    );
  });

  it('reads a typed manual amount with a dot or a comma, and leaves text that is no number to the service', () => {
    expect(decode(CreateManualExpenseBody, manualExpense(AT_LIMIT)).amount).toBe(AT_LIMIT);
    expect(decode(CreateManualExpenseBody, manualExpense(`${AT_LIMIT},00`)).amount).toBe(
      `${AT_LIMIT},00`,
    );
    expect(() => decode(CreateManualExpenseBody, manualExpense(String(JUST_OVER)))).toThrow(
      'The amount is too large',
    );
    expect(() => decode(CreateManualExpenseBody, manualExpense('99999999999999999'))).toThrow(
      'The amount is too large',
    );
    expect(decode(CreateManualExpenseBody, manualExpense('twelve')).amount).toBe('twelve');
  });

  it('holds for split parts and bill payments too', () => {
    expect(decode(SplitPartInput, { amount: STORABLE }).amount).toBe(STORABLE);
    expect(() => decode(SplitPartInput, { amount: JUST_OVER })).toThrow('The amount is too large');
    expect(decode(AddPayablePaymentBody, { amount: String(STORABLE) }).amount).toBe(STORABLE);
    expect(() => decode(AddPayablePaymentBody, { amount: String(JUST_OVER) })).toThrow(
      'The amount is too large',
    );
  });

  it('holds for a receipt split and a dropped statement row booked by hand', () => {
    // A receipt's own figures are compared with the stored ones by the service: autosave sends all.
    expect(
      decode(ReceiptParsedDataInput, {
        amount: STORABLE,
        lineItems: [{ description: 'Wireless Buds', amount: STORABLE }],
      }).amount,
    ).toBe(STORABLE);
    expect(() => decode(ReceiptParsedDataInput, { tax: JUST_OVER })).toThrow(
      'The amount is too large',
    );
    expect(() =>
      decode(ApplyReceiptSplitBody, { items: [{ description: 'Wireless Buds', amount: JUST_OVER }] }),
    ).toThrow('The amount is too large');
    const row = { transactionDate: '2026-02-20' };
    expect(decode(ConvertDroppedSampleTransactionInput, { ...row, debit: STORABLE }).debit).toBe(
      STORABLE,
    );
    expect(() => decode(ConvertDroppedSampleTransactionInput, { ...row, credit: JUST_OVER })).toThrow(
      'The amount is too large',
    );
  });

  const CLF_OVER = 100_000_000_001;

  it('re-checks only the receipt figures an edit changes, or all of them under a new currency', () => {
    const stored = {
      currency: 'CLF',
      amount: CLF_OVER,
      tax: 1,
      lineItems: [{ description: 'Wireless Buds', amount: CLF_OVER }],
    };
    // Autosave sends every field back: only the vendor changed.
    expect(withReceiptEdits(stored, { ...stored, vendor: 'ACME Store' }, 'EUR').vendor).toBe('ACME Store');
    expect(() => withReceiptEdits(stored, { amount: CLF_OVER + 1 }, 'EUR')).toThrow(BadRequestException);
    expect(() =>
      withReceiptEdits(stored, {
        lineItems: [...stored.lineItems, { description: 'Case', amount: CLF_OVER + 5 }],
      }, 'EUR'),
    ).toThrow(BadRequestException);
    expect(() => withReceiptEdits({ ...stored, currency: 'EUR' }, { currency: 'CLF' }, 'EUR')).toThrow(
      BadRequestException,
    );
    expect(withReceiptEdits({ currency: 'EUR' }, { amount: CLF_OVER }, 'EUR').amount).toBe(CLF_OVER);
  });

  it('reads a receipt with no currency of its own as in the workspace currency, as the form does', () => {
    // A line read by OCR off a barcode (an ISBN starts 978), stored with no currency.
    const barcode = 9_780_000_000_000;
    const stored = {
      vendor: 'Example Shop',
      amount: 12.5,
      lineItems: [
        { description: 'Widget', amount: 12.5 },
        { description: 'Code 9780000000000', amount: barcode },
      ],
    };
    // The form sends the workspace currency for such a receipt: no change, so no re-check.
    const renamed = { ...stored, vendor: 'Example Shop Renamed', currency: 'USD' };
    expect(withReceiptEdits(stored, renamed, 'USD').vendor).toBe('Example Shop Renamed');
    expect(withReceiptEdits(stored, { ...renamed, currency: 'usd' }, 'USD').vendor).toBe(
      'Example Shop Renamed',
    );
    // Another currency is a change: every figure is held to its limit.
    expect(() => withReceiptEdits(stored, { ...renamed, currency: 'KWD' }, 'USD')).toThrow(
      BadRequestException,
    );
    // A changed figure of such a receipt is held to the workspace currency's limit.
    let refusal: unknown;
    try {
      withReceiptEdits(stored, { amount: 9_000_000_000_001 }, 'USD');
    } catch (error) {
      refusal = error;
    }
    expect((refusal as BadRequestException).getResponse()).toMatchObject({
      params: { field: 'parsedData.amount', currency: 'USD', max: '9000000000000' },
    });
  });

  it('names the receipt field that is too large', () => {
    let refusal: unknown;
    try {
      withReceiptEdits({ currency: 'CLF' }, { tax: CLF_OVER }, 'EUR');
    } catch (error) {
      refusal = error;
    }
    expect((refusal as BadRequestException).getResponse()).toMatchObject({
      params: { field: 'parsedData.tax', currency: 'CLF' },
    });
  });

  it('checks the row a receipt books in its currency, unless it books the same figure again', () => {
    const receipt = { parsedData: { amount: CLF_OVER }, subject: 'Wireless Buds' } as Receipt;
    // Approving books a new row.
    expect(() => receiptTransactionFields(receipt, 'workspace-1', 'CLF')).toThrow(
      BadRequestException,
    );
    expect(receiptTransactionFields(receipt, 'workspace-1', 'EUR').amount).toBe(CLF_OVER);
    // A vendor edit syncs a row booked before the limit: its figure stays.
    const booked = { amount: String(CLF_OVER), currency: 'CLF' };
    expect(receiptTransactionFields(receipt, 'workspace-1', 'CLF', undefined, booked).amount).toBe(
      CLF_OVER,
    );
    expect(() =>
      receiptTransactionFields(receipt, 'workspace-1', 'CLF', undefined, {
        amount: '10',
        currency: 'CLF',
      }),
    ).toThrow(BadRequestException);
  });
});
