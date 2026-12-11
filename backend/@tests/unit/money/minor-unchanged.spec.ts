import fc from 'fast-check';
import { amountScaleOf, minorUnitsOf } from '../../../src/contracts/common/currency-minor-units';
import * as core from '../../../src/contracts/money/minor';

/**
 * The money functions as they were before they moved into the core, frozen
 * here: the move must not change one result, down to the sign of zero.
 *
 * Two references were changed on purpose when the core got one rounding: negative zero
 * becomes 0 (`roundHalfAwayFromZero`), and `roundToScale` rounds half away from zero with the
 * float tail dropped, like `roundToCurrency` (1.005 is 1.01, -1.125 is -1.13).
 */

function minorPerMajor(currency?: string | null): number {
  return 10 ** amountScaleOf(currency);
}

function roundHalfAwayFromZero(value: number): number {
  return (value < 0 ? -Math.round(-value) : Math.round(value)) + 0;
}

function toMinor(amount: number | string, currency?: string | null): number {
  const value = typeof amount === 'string' ? Number(amount) : amount;

  if (!Number.isFinite(value)) {
    throw new Error(`Cannot convert ${JSON.stringify(amount)} to minor units`);
  }

  const minor = roundHalfAwayFromZero(value * minorPerMajor(currency));

  // Past this point integer arithmetic stops being exact, so fail loudly
  // rather than quietly returning a number that is nearly right.
  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Amount ${value} is too large to represent exactly in minor units`);
  }

  return minor;
}

function fromMinor(minor: number, currency?: string | null): number {
  if (!Number.isInteger(minor)) {
    throw new Error(`Minor units must be a whole number, got ${minor}`);
  }

  return minor / minorPerMajor(currency);
}

function convertMinor(minor: number, from: string, to: string, rate: number): number {
  const shift = amountScaleOf(to) - amountScaleOf(from);
  const converted = minor * rate;
  if (shift === 0) {
    return roundHalfAwayFromZero(converted);
  }
  return roundHalfAwayFromZero(shift > 0 ? converted * 10 ** shift : converted / 10 ** -shift);
}

function roundToScale(value: number, currency?: string | null): number {
  const scale = 10 ** amountScaleOf(currency);
  return roundHalfAwayFromZero(Number((value * scale).toPrecision(15))) / scale;
}

function roundToCurrency(value: number, currency: string | null | undefined): number {
  const scale = 10 ** minorUnitsOf(currency);
  // toPrecision drops the float tail first: 1.005 * 100 is 100.49999999999999.
  return roundHalfAwayFromZero(Number((value * scale).toPrecision(15))) / scale;
}

const comparedDecimals = (currency: string | null | undefined): number =>
  minorUnitsOf(currency) === 3 ? 3 : 2;

const addMoney = (
  left: number | string,
  right: number | string,
  currency?: string | null,
): number => fromMinor(toMinor(left, currency) + toMinor(right, currency), currency);

const CURRENCIES = [undefined, null, 'EUR', 'KWD', 'JPY', 'CLF', 'ZZM', ' kwd '] as const;
const currency = fc.constantFrom(...CURRENCIES);
/** Weighted to the halves rounding turns on, of both signs. */
const halves = fc
  .tuple(fc.integer({ min: -10_000_000, max: 10_000_000 }), fc.constantFrom(100, 1000, 10_000))
  .map(([whole, scale]) => (whole * 10 + 5) / (scale * 10));
const amount = fc.oneof(
  halves,
  fc.double({ min: -1e12, max: 1e12, noNaN: true }),
  fc.constantFrom(0, -0, 1.005, -1.125, 2.675, -0.004),
);
const textOrNumber = fc.oneof(amount, halves.map(String));

/** The result, or the message thrown: two functions agree on both. */
const outcome = (run: () => unknown) => {
  try {
    return { value: run() };
  } catch (error) {
    return { thrown: (error as Error).message };
  }
};
const same = (before: () => unknown, after: () => unknown) => {
  const [left, right] = [outcome(before), outcome(after)];
  expect(Object.keys(right)).toEqual(Object.keys(left));
  expect(Object.is(Object.values(right)[0], Object.values(left)[0])).toBe(true);
};

describe('money core: the moved functions', () => {
  const runs = { numRuns: 2000 };

  it('round as before', () => {
    fc.assert(
      fc.property(amount, currency, (value, code) => {
        same(() => roundHalfAwayFromZero(value), () => core.roundHalfAwayFromZero(value));
        same(() => roundToScale(value, code), () => core.roundToScale(value, code));
        same(() => roundToCurrency(value, code), () => core.roundToCurrency(value, code));
        same(() => minorPerMajor(code), () => core.minorPerMajor(code));
        same(() => comparedDecimals(code), () => core.comparedDecimals(code));
      }),
      runs,
    );
  });

  it('convert to and from minor units as before', () => {
    fc.assert(
      fc.property(textOrNumber, textOrNumber, currency, currency, (left, right, from, to) => {
        same(() => toMinor(left, from), () => core.toMinor(left, from));
        same(() => addMoney(left, right, from), () => core.addMoney(left, right, from));
        const minor = Math.trunc(Number(left));
        same(() => fromMinor(minor, from), () => core.fromMinor(minor, from));
        same(
          () => convertMinor(minor, from ?? 'EUR', to ?? 'EUR', Number(right)),
          () => core.convertMinor(minor, from ?? 'EUR', to ?? 'EUR', Number(right)),
        );
      }),
      runs,
    );
  });

  it('refuse what they refused', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 1e17, 'abc', '']) {
      same(() => toMinor(bad, 'EUR'), () => core.toMinor(bad, 'EUR'));
    }
    same(() => fromMinor(1.5, 'EUR'), () => core.fromMinor(1.5, 'EUR'));
  });
});
