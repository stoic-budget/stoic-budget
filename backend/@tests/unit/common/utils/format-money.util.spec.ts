import { formatMoney, moneyOrDash } from '@/common/utils/format-money.util';

describe('moneyOrDash', () => {
  it('writes a known amount as formatMoney does', () => {
    expect(moneyOrDash(1234.5, 'en')).toBe(formatMoney(1234.5, 'en'));
  });

  it('writes zero as a figure, not a dash', () => {
    expect(moneyOrDash(0, 'en')).toBe('0.00');
  });

  it('writes an unknown amount (a currency with no rate) as a dash', () => {
    expect(moneyOrDash(null, 'en')).toBe('—');
  });
});
