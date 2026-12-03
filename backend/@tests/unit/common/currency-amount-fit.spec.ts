import { BadRequestException } from '@nestjs/common';
import { Schema } from 'effect';
import { assertAmountsFitCurrency } from '@/common/utils/currency-amount-fit.util';
import {
  AddStatementRowBody,
  CreateWalletBody,
  fitsCurrencyMinorUnits,
  LoanPaymentSplitBody,
} from '@/contracts';

const decode = <S extends Schema.Top & Schema.Codec<unknown, unknown, never, never>>(
  schema: S,
  value: unknown,
) => Schema.decodeUnknownSync(schema)(value);

describe('amounts take the currency\'s minor units (#1216)', () => {
  describe('fitsCurrencyMinorUnits', () => {
    it('lets KWD, BHD and TND amounts carry a third decimal and USD and JPY not', () => {
      expect(fitsCurrencyMinorUnits(12.345, 'KWD')).toBe(true);
      expect(fitsCurrencyMinorUnits(0.001, 'BHD')).toBe(true);
      expect(fitsCurrencyMinorUnits(2000.125, 'TND')).toBe(true);
      expect(fitsCurrencyMinorUnits(12.345, 'USD')).toBe(false);
      expect(fitsCurrencyMinorUnits(12.34, 'USD')).toBe(true);
      expect(fitsCurrencyMinorUnits(1500, 'JPY')).toBe(true);
      expect(fitsCurrencyMinorUnits(1500.5, 'JPY')).toBe(true);
      expect(fitsCurrencyMinorUnits(1500.555, 'JPY')).toBe(false);
    });

    it('takes two decimals when the currency is unknown or left out', () => {
      expect(fitsCurrencyMinorUnits(12.34, undefined)).toBe(true);
      expect(fitsCurrencyMinorUnits(12.345, null)).toBe(false);
    });
  });

  describe('the request contracts', () => {
    it('take a third decimal in a loan interest, a statement row and a credit limit', () => {
      expect(decode(LoanPaymentSplitBody, { interest: 12.345 })).toEqual({ interest: 12.345 });
      expect(
        decode(AddStatementRowBody, {
          transactionDate: '2026-12-01',
          counterpartyName: 'ACME Store - Wireless Buds',
          amount: -12.345,
        }).amount,
      ).toBe(-12.345);
      expect(decode(CreateWalletBody, { name: 'Card', creditLimit: 500.125 }).creditLimit).toBe(500.125);
    });

    it('still refuse a fourth decimal', () => {
      expect(() => decode(LoanPaymentSplitBody, { interest: 12.3456 })).toThrow();
      expect(() => decode(CreateWalletBody, { name: 'Card', creditLimit: 500.1255 })).toThrow();
    });
  });

  describe('assertAmountsFitCurrency', () => {
    it('lets a KWD amount through with three decimals and refuses it for USD, naming the field', () => {
      expect(() => assertAmountsFitCurrency([12.345], 'KWD', 'interest')).not.toThrow();
      expect(() => assertAmountsFitCurrency([12.345], 'USD', 'interest')).toThrow(BadRequestException);
      try {
        assertAmountsFitCurrency([12.345], 'USD', 'interest');
      } catch (error) {
        expect(JSON.stringify((error as BadRequestException).getResponse())).toContain(
          'interest: USD takes at most 2 decimal places',
        );
      }
    });

    it('skips empty values and leaves a USD and a JPY amount alone', () => {
      expect(() => assertAmountsFitCurrency([null, undefined, 12.34], 'USD', 'amount')).not.toThrow();
      expect(() => assertAmountsFitCurrency([1500], 'JPY', 'amount')).not.toThrow();
      expect(() => assertAmountsFitCurrency([1500.5], 'JPY', 'amount')).not.toThrow();
    });
  });
});
