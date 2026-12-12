import { fillMissing, gapsWithoutDays, logGap, withGapLog } from '@/common/utils/gap-log';

const first = { currency: 'XTS', firstDay: '2026-02-01' };
const second = { currency: 'XXX', firstDay: '2026-01-15' };

describe('fillMissing', () => {
  it('adds the day of a currency the answer names without one', () => {
    withGapLog(() => {
      logGap('XTS', first.firstDay);
      logGap('XXX', second.firstDay);

      // A report over two periods that kept the days of one of them.
      const answer = { missingRates: ['XTS', 'XXX'], missing: [first] };

      expect(gapsWithoutDays(answer)).toEqual(['.missingRates: no day for XXX']);
      expect(fillMissing(answer)).toMatchObject({ missing: [first, second] });
    });
  });

  it('adds nothing where no rate is missing', () => {
    withGapLog(() => {
      expect(fillMissing({ unconverted: [] })).toEqual({ unconverted: [] });
      expect(fillMissing([{ id: '1' }])).toEqual([{ id: '1' }]);
    });
  });

  it('leaves a `missing` that lists something else alone', () => {
    withGapLog(() => {
      logGap('XTS', first.firstDay);

      expect(fillMissing({ missing: ['date column'] })).toEqual({ missing: ['date column'] });
    });
  });
});
