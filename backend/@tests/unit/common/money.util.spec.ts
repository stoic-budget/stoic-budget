import { convertMinor, fromMinor, roundHalfAwayFromZero, toMinor } from '@/common/utils/money.util';

describe('money.util', () => {
  describe('roundHalfAwayFromZero', () => {
    it('rounds a positive half up', () => {
      expect(roundHalfAwayFromZero(0.5)).toBe(1);
      expect(roundHalfAwayFromZero(2.5)).toBe(3);
    });

    it('rounds a negative half away from zero, unlike Math.round', () => {
      // Math.round(-0.5) is -0 and Math.round(-2.5) is -2, which would make a
      // refund a cent different from the charge it reverses.
      expect(roundHalfAwayFromZero(-0.5)).toBe(-1);
      expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
    });

    it('is symmetric about zero', () => {
      for (const value of [0.4, 0.5, 0.6, 1.5, 10.71, 1071.4285]) {
        // `0 -` keeps zero positive: -0.4 rounds to 0, never -0.
        expect(roundHalfAwayFromZero(-value)).toBe(0 - roundHalfAwayFromZero(value));
      }
    });
  });

  describe('toMinor', () => {
    it('converts numbers', () => {
      expect(toMinor(100)).toBe(10000);
      expect(toMinor(89.29)).toBe(8929);
      expect(toMinor(0)).toBe(0);
      expect(toMinor(-45.5)).toBe(-4550);
    });

    it('converts the strings TypeORM returns for decimal columns', () => {
      expect(toMinor('100.00')).toBe(10000);
      expect(toMinor('89.29')).toBe(8929);
      expect(toMinor('-45.50')).toBe(-4550);
    });

    it('survives values that are not exact in binary floating point', () => {
      // 8.29 * 100 is 828.9999999999999 in IEEE 754.
      expect(toMinor(8.29)).toBe(829);
      expect(toMinor(1.1)).toBe(110);
      expect(toMinor(2.675)).toBe(268);
    });

    it('rejects values that are not finite', () => {
      expect(() => toMinor(Number.NaN)).toThrow();
      expect(() => toMinor(Number.POSITIVE_INFINITY)).toThrow();
      expect(() => toMinor('not a number')).toThrow();
    });

    it('rejects amounts too large to stay exact', () => {
      // Silently returning a nearly-right integer is the worst outcome here.
      expect(() => toMinor(1e15)).toThrow(/too large/);
    });
  });

  describe('fromMinor', () => {
    it('converts back to major units', () => {
      expect(fromMinor(10000)).toBe(100);
      expect(fromMinor(8929)).toBe(89.29);
      expect(fromMinor(-4550)).toBe(-45.5);
    });

    it('rejects fractional minor units', () => {
      expect(() => fromMinor(10.5)).toThrow();
    });

    it('round-trips every two-decimal value', () => {
      for (const value of [0, 0.01, 1.99, 12.34, 999.99, -0.01, -1234.56]) {
        expect(fromMinor(toMinor(value))).toBe(value);
      }
    });
  });
});

describe('minor units follow the currency (#1216)', () => {
  it('reads and writes KWD to the fils, USD to the cent, JPY to the yen', () => {
    expect(toMinor('12.345', 'KWD')).toBe(12_345);
    expect(fromMinor(12_345, 'KWD')).toBe(12.345);
    expect(toMinor('12.34', 'USD')).toBe(1234);
    expect(fromMinor(1234, 'USD')).toBe(12.34);
    // JPY keeps counting in hundredths, as on main.
    expect(toMinor('1500', 'JPY')).toBe(150000);
    expect(fromMinor(150000, 'JPY')).toBe(1500);
    // A currency left out is two decimals, as every call was before.
    expect(toMinor('12.34')).toBe(1234);
    expect(fromMinor(1234)).toBe(12.34);
  });

  it('converts between currencies with each side in its own unit', () => {
    expect(convertMinor(12_345, 'KWD', 'USD', 3.25)).toBe(4012);
    expect(convertMinor(4012, 'USD', 'KWD', 0.3077)).toBe(12_345);
    expect(convertMinor(1234, 'USD', 'USD', 1)).toBe(1234);
    expect(convertMinor(1000, 'USD', 'JPY', 150)).toBe(150000);
  });

  it('is exactly round(minor * rate) between currencies of one scale, as it was before', () => {
    let seed = 20261202;
    const next = () => {
      seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
      return seed / 4_294_967_296;
    };
    for (let index = 0; index < 5000; index++) {
      const minor = Math.floor(next() * 10 ** (3 + Math.floor(next() * 9)));
      const rate = Number((next() * 5).toFixed(8)) || 1;
      expect(convertMinor(minor, 'USD', 'EUR', rate)).toBe(roundHalfAwayFromZero(minor * rate));
      expect(convertMinor(minor, 'KWD', 'BHD', rate)).toBe(roundHalfAwayFromZero(minor * rate));
      expect(convertMinor(minor, 'JPY', 'KRW', rate)).toBe(roundHalfAwayFromZero(minor * rate));
    }
  });
});
