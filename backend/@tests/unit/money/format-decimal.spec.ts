import { formatDecimal, storedDecimal } from '@/common/utils/money.util';

describe('amounts as text', () => {
  it.each([
    ['EUR', 12.345, '12.35'],
    ['KWD', 1.125, '1.125'],
    ['KWD', 12.3456, '12.346'],
    ['JPY', 1234.5, '1235'],
    [undefined, 1.005, '1.01'],
  ])('%s %s prints as %s', (currency, value, expected) => {
    expect(formatDecimal(value, currency)).toBe(expected);
  });

  it('keeps the stored scale for a file the app reads back', () => {
    expect(storedDecimal(1.125, 'KWD')).toBe('1.125');
    expect(storedDecimal(1500, 'JPY')).toBe('1500.00');
    expect(storedDecimal(12.345, 'EUR')).toBe('12.35');
  });
});
