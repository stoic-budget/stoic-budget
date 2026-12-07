import { rated } from '../../../src/contracts/money/rated';

describe('rated', () => {
  it('passes a figure through when every currency had a rate', () => {
    const none = rated([]);

    expect(none.unrated).toBe(false);
    expect(none.known(12.5)).toBe(12.5);
  });

  it('answers null, never a smaller sum, when a currency has no rate', () => {
    const some = rated([{ currency: 'ZZM', firstDay: '2026-03-16' }]);

    expect(some.unrated).toBe(true);
    expect(some.known(12.5)).toBeNull();
    expect(some.missing).toEqual([{ currency: 'ZZM', firstDay: '2026-03-16' }]);
  });
});
