import { describe, expect, it } from 'vitest';
import { reviewRowAmount } from './review-row-amount';

describe('reviewRowAmount', () => {
  it('marks money in with a plus and money out with a minus', () => {
    expect(reviewRowAmount({ amount: 2200, transactionType: 'income' }, 'GBP', 'en')).toEqual({
      figure: '+2,200.00',
      currency: 'GBP',
      color: 'var(--color-success-soft-text)',
    });
    expect(reviewRowAmount({ amount: 158, transactionType: 'expense' }, 'GBP', 'en')).toMatchObject({
      figure: '−158.00',
      color: 'var(--foreground)',
    });
  });

  it('prints a receipt, which has no direction, as a bare figure', () => {
    expect(reviewRowAmount({ amount: 18.02 }, 'EUR', 'en')?.figure).toBe('18.02');
  });

  it('prints nothing for an amount that is not known', () => {
    expect(reviewRowAmount({ amount: null }, 'EUR', 'en')).toBeNull();
  });

  it('signs nothing that rounds to zero, and never doubles a sign', () => {
    expect(reviewRowAmount({ amount: 0, transactionType: 'expense' }, 'GBP', 'en')?.figure).toBe(
      '0.00',
    );
    expect(reviewRowAmount({ amount: 0.004, transactionType: 'income' }, 'GBP', 'en')?.figure).toBe(
      '0.00',
    );
    expect(reviewRowAmount({ amount: -5, transactionType: 'expense' }, 'GBP', 'en')?.figure).toBe(
      '\u22125.00',
    );
  });
});
