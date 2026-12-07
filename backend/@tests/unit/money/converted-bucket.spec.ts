import fc from 'fast-check';
import { convertedBucket, roundConvertedRow } from '@/common/utils/money.util';

describe('a bucket of rows that share an amount', () => {
  const amount = fc.integer({ min: -1_000_000, max: 1_000_000 }).map(cents => cents / 1000);
  const count = fc.integer({ min: 1, max: 40 });

  it('is the same as adding each row on its own', () => {
    fc.assert(
      fc.property(amount, count, fc.constantFrom('EUR', 'KWD', 'USD'), (one, n, currency) => {
        let sum = 0;
        for (let i = 0; i < n; i += 1) {
          sum += roundConvertedRow(one, currency);
        }
        expect(convertedBucket(one, n, currency)).toBeCloseTo(sum, 6);
      }),
    );
  });

  it('adds up the same however the rows are split into buckets', () => {
    fc.assert(
      fc.property(amount, count, count, (one, a, b) => {
        const whole = convertedBucket(one, a + b, 'EUR');
        const parts = convertedBucket(one, a, 'EUR') + convertedBucket(one, b, 'EUR');
        expect(whole).toBeCloseTo(parts, 6);
      }),
    );
  });

  // B7: Math.round rounds -1.125 to -1.12 and 1.125 to 1.13, so a refund does not mirror its
  // charge. It starts passing when roundConvertedRow becomes roundToCurrency; then drop `.fails`.
  it.fails('mirrors a refund: the same rows with the other sign give the opposite total', () => {
    fc.assert(
      fc.property(amount, count, (one, n) => {
        expect(convertedBucket(-one, n, 'EUR') + convertedBucket(one, n, 'EUR')).toBeCloseTo(0, 6);
      }),
    );
  });
});
