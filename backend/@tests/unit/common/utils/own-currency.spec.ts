import { currencyOrOwn, fillOwnCurrency } from '@/common/utils/currency.util';

const OWN = 'GBP';

describe('a row with no currency is in the workspace own', () => {
  it('takes the own code for an empty or blank value only', () => {
    expect(currencyOrOwn('', OWN)).toBe(OWN);
    expect(currencyOrOwn('  ', OWN)).toBe(OWN);
    expect(currencyOrOwn(null, OWN)).toBe(OWN);
  });

  it('trims and upper-cases a three-letter code', () => {
    expect(currencyOrOwn(' eur ', OWN)).toBe('EUR');
  });

  it('leaves a code that is not three letters exactly as scanned, as fillOwnCurrency does', () => {
    const scanned = ' usdt';
    const [row] = fillOwnCurrency([{ currency: scanned }], OWN);

    expect(currencyOrOwn(scanned, OWN)).toBe(scanned);
    expect(row.currency).toBe(scanned);
  });
});
