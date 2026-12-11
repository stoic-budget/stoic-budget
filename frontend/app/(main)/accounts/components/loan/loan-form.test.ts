import { describe, expect, it } from 'vitest';
import type { LoanTermsItem } from '@/app/lib/contracts';
import { emptyLoanForm, formToBody, type LoanForm, parseNumber, termsToForm } from './loan-form';

const filled = (patch: Partial<LoanForm> = {}): LoanForm => ({
  ...emptyLoanForm(12_000, '2026-03-15'),
  termMonths: '60',
  annualRate: '4,5',
  ...patch,
});

describe('loan form', () => {
  it('reads a comma as the decimal mark and refuses what is not a number', () => {
    expect(parseNumber('4,5')).toBe(4.5);
    expect(parseNumber(' 12 ')).toBe(12);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });

  it('starts a new loan from what the account owes, on today’s day of the month', () => {
    expect(emptyLoanForm(12_000, '2026-03-15')).toMatchObject({
      principal: '12000',
      startDate: '2026-03-15',
      paymentDay: '15',
    });
    expect(emptyLoanForm(0, '2026-03-15').principal).toBe('');
  });

  it('sends the terms it shows', () => {
    expect(
      formToBody(
        filled({
          rateChanges: [{ from: '2027-03-15', annualRate: '3.9' }],
          extraPayments: [{ date: '2026-09-15', amount: '500' }],
          monthlyExtra: '50',
          monthlyExtraFrom: '2026-04-15',
          extraMode: 'reduce_payment',
        }),
      ),
    ).toEqual({
      principal: 12_000,
      startDate: '2026-03-15',
      termMonths: 60,
      paymentDay: 15,
      method: 'annuity',
      dayCount: '30/360',
      annualRate: 4.5,
      rateChanges: [{ from: '2027-03-15', annualRate: 3.9 }],
      extraPayments: [{ date: '2026-09-15', amount: 500 }],
      recurringExtra: { amount: 50, from: '2026-04-15' },
      extraMode: 'reduce_payment',
      autoSplit: false,
      remindDaysBefore: 3,
    });
  });

  it('reminds by default, sends null when reminders are off, and refuses a day count it would refuse', () => {
    expect(emptyLoanForm(12_000, '2026-03-15')).toMatchObject({ remind: true, remindDaysBefore: '3' });
    expect(formToBody(filled({ remind: false }))?.remindDaysBefore).toBeNull();
    expect(formToBody(filled({ remindDaysBefore: '0' }))?.remindDaysBefore).toBe(0);
    expect(formToBody(filled({ remindDaysBefore: '31' }))).toBeNull();
    expect(formToBody(filled({ remindDaysBefore: '' }))).toBeNull();
    // Off, the days field is not shown, so what it holds is not checked.
    expect(formToBody(filled({ remind: false, remindDaysBefore: '' }))).not.toBeNull();
  });

  it('sends no more than the API keeps: rates to four decimals, amounts under 10^12', () => {
    expect(formToBody(filled({ annualRate: '4,1234' }))?.annualRate).toBe(4.1234);
    expect(formToBody(filled({ annualRate: '4,12345' }))).toBeNull();
    expect(
      formToBody(filled({ rateChanges: [{ from: '2027-03-15', annualRate: '3.98765' }] })),
    ).toBeNull();
    expect(formToBody(filled({ principal: '999999999999.99' }))?.principal).toBe(999_999_999_999.99);
    expect(formToBody(filled({ principal: '1000000000000' }))).toBeNull();
  });

  it('sends nothing rather than drop a half-filled row it shows', () => {
    expect(formToBody(filled({ rateChanges: [{ from: '', annualRate: '3' }] }))).toBeNull();
    expect(formToBody(filled({ extraPayments: [{ date: '2026-09-15', amount: '' }] }))).toBeNull();
    expect(formToBody(filled({ monthlyExtra: '50', monthlyExtraFrom: '' }))).toBeNull();
  });

  it('refuses terms the API would refuse', () => {
    expect(formToBody(filled({ paymentDay: '32' }))).toBeNull();
    expect(formToBody(filled({ termMonths: '12.5' }))).toBeNull();
    expect(formToBody(filled({ annualRate: '101' }))).toBeNull();
    expect(formToBody(filled({ principal: '0.001' }))).toBeNull();
    expect(formToBody(filled({ startDate: '' }))).toBeNull();
  });

  it('leaves the monthly extra out when its amount is empty', () => {
    expect(formToBody(filled())?.recurringExtra).toBeNull();
  });

  it('round-trips stored terms', () => {
    const terms: LoanTermsItem = {
      id: 'terms-1',
      walletId: 'wallet-1',
      currency: 'EUR',
      principal: '9000.00',
      startDate: '2026-01-31',
      termMonths: 48,
      paymentDay: 31,
      method: 'linear',
      dayCount: 'actual/365',
      annualRate: '4.9000',
      rateChanges: [{ from: '2027-01-31', annualRate: 3.9 }],
      extraPayments: [],
      recurringExtra: { amount: 25, from: '2026-06-30' },
      extraMode: 'reduce_term',
      autoSplit: true,
      remindDaysBefore: null,
      createdAt: '2026-01-31T10:00:00.000Z',
      updatedAt: '2026-01-31T10:00:00.000Z',
    };
    expect(formToBody(termsToForm(terms))).toEqual({
      principal: 9000,
      startDate: '2026-01-31',
      termMonths: 48,
      paymentDay: 31,
      method: 'linear',
      dayCount: 'actual/365',
      annualRate: 4.9,
      rateChanges: [{ from: '2027-01-31', annualRate: 3.9 }],
      extraPayments: [],
      recurringExtra: { amount: 25, from: '2026-06-30' },
      extraMode: 'reduce_term',
      autoSplit: true,
      remindDaysBefore: null,
    });
  });
});

describe('loan form amounts in the account\'s currency (#1216)', () => {
  it('takes fils for a KWD loan, extra payment and monthly extra', () => {
    const body = formToBody(
      filled({
        principal: '1000.125',
        extraPayments: [{ date: '2026-09-15', amount: '0.001' }],
        monthlyExtra: '25.5',
        monthlyExtraFrom: '2026-06-30',
      }),
      'KWD',
    );

    expect(body?.principal).toBe(1000.125);
    expect(body?.extraPayments).toEqual([{ date: '2026-09-15', amount: 0.001 }]);
    expect(body?.recurringExtra).toEqual({ amount: 25.5, from: '2026-06-30' });
  });

  it('refuses a third decimal for USD and none-given, as before', () => {
    expect(formToBody(filled({ principal: '1000.125' }), 'USD')).toBeNull();
    expect(formToBody(filled({ principal: '1000.125' }))).toBeNull();
    expect(formToBody(filled({ principal: '1000.12' }), 'USD')?.principal).toBe(1000.12);
  });

  it('refuses a fourth decimal for KWD and keeps JPY at two decimals, as before', () => {
    expect(formToBody(filled({ principal: '1000.1255' }), 'KWD')).toBeNull();
    expect(formToBody(filled({ principal: '120000.55' }), 'JPY')?.principal).toBe(120000.55);
    expect(formToBody(filled({ principal: '120000.555' }), 'JPY')).toBeNull();
    expect(formToBody(filled({ principal: '120000' }), 'JPY')?.principal).toBe(120000);
  });
});

describe('loan amounts as typed', () => {
  it('reads grouped amounts as every money field does', () => {
    expect(formToBody(filled({ principal: '1 234,50' }), 'EUR')?.principal).toBe(1234.5);
    expect(formToBody(filled({ principal: '1.234,50' }), 'EUR')?.principal).toBe(1234.5);
  });

  it('refuses "1,000" in a two-decimal currency instead of reading it as 1', () => {
    expect(formToBody(filled({ principal: '1,000' }), 'EUR')).toBeNull();
    expect(formToBody(filled({ principal: '1,000' }), 'KWD')).toBeNull();
    expect(formToBody(filled({ principal: '1.000' }), 'KWD')?.principal).toBe(1);
  });
});
