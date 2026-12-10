import { decimalFromMinor } from '../../../src/contracts/money/amount';
import {
  roundHalfAwayFromZero,
  roundOrNull,
  roundToDecimals,
  roundToScale,
} from '../../../src/contracts/money/minor';

/** Call sites that moved to the core give the figure they gave before. */
describe('money core: sites that moved onto it', () => {
  it('an unknown figure stays null and a known one is rounded as before', () => {
    expect(roundOrNull(null)).toBeNull();
    expect(roundOrNull(undefined, 'KWD')).toBeNull();
    expect(roundOrNull(0)).toBe(0);
    expect(roundOrNull(1.2345)).toBe(roundToScale(1.2345));
    expect(roundOrNull(1.2345, 'KWD')).toBe(1.235);
  });

  it.each([0, 2, 3, 4])('splits a foreign amount at %i decimals as the old helper did', scale => {
    const unit = 10 ** scale;
    for (const value of [0, 1.005, -1.125, 12.34567, 999999.99995]) {
      expect(roundToDecimals(value, scale)).toBe(
        roundHalfAwayFromZero(Number((value * unit).toPrecision(15))) / unit,
      );
    }
  });

  it('prints whole hundredths as toFixed(2) did, in DATEV texts and e-invoices', () => {
    for (let minor = -100_500; minor <= 100_500; minor += 7) {
      expect(decimalFromMinor(minor, 2)).toBe((minor / 100).toFixed(2));
    }
  });

  it('refuses the same unit prices as the toFixed(2) comparison did', () => {
    for (let thousandths = 0; thousandths <= 100_000; thousandths += 1) {
      const price = thousandths / 1000;
      expect(roundToScale(price) !== price).toBe(Number(price.toFixed(2)) !== price);
    }
  });
});
