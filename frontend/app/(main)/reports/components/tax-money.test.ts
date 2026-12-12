import { describe, expect, it } from 'vitest';
import { taxMoney } from './tax-money';

describe('taxMoney', () => {
  it('prints whole amounts bare and others in the currency’s own digits', () => {
    expect(taxMoney(20, 'EUR', 'en')).toBe('€20');
    expect(taxMoney(20.04, 'EUR', 'en')).toBe('€20.04');
    expect(taxMoney(-20.04, 'EUR', 'en')).toBe('−€20.04');
    expect(taxMoney(12.345, 'KWD', 'en')).toMatch(/^KWD.12\.345$/);
    expect(taxMoney(1500, 'JPY', 'en')).toBe('¥1,500');
  });
});
