import { formatAmount } from '../../../../src/modules/balance/balance-export';

describe('an exported balance amount', () => {
  it('prints the digits of its own currency', () => {
    expect(formatAmount(12.345, 'EUR')).toBe('12.35 EUR');
    expect(formatAmount(12.3456, 'KWD')).toBe('12.346 KWD');
    expect(formatAmount(1234.5, 'JPY')).toBe('1235 JPY');
  });
});
