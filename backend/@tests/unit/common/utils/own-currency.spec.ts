import { currencyAsScanned, fillOwnCurrency } from '@/common/utils/currency.util';

const OWN = 'GBP';

describe('a row with no currency is in the workspace own', () => {
  it('takes the own code for an empty or blank value only', () => {
    expect(currencyAsScanned('', OWN)).toBe(OWN);
    expect(currencyAsScanned('  ', OWN)).toBe(OWN);
    expect(currencyAsScanned(null, OWN)).toBe(OWN);
  });

  it('leaves any other code exactly as scanned, as fillOwnCurrency does', () => {
    for (const scanned of [' usdt', 'eur', 'USD ', 'USDT']) {
      const [row] = fillOwnCurrency([{ currency: scanned }], OWN);

      expect(currencyAsScanned(scanned, OWN)).toBe(scanned);
      expect(row.currency).toBe(scanned);
    }
  });
});
