import { isRealDate, rowDate } from '@/modules/parsing/helpers/row-date.helper';

const day = (date: Date | null) =>
  date && [date.getFullYear(), date.getMonth() + 1, date.getDate()];

describe('rowDate', () => {
  it('reads a real day', () => {
    expect(day(rowDate('05.02.2026'))).toEqual([2026, 2, 5]);
    expect(day(rowDate('29/02/28'))).toEqual([2028, 2, 29]);
  });

  it.each(['31.02.2026', '31/04/26', '2026-02-31'])(
    'passes %s, a day its month lacks, on as an invalid date (#2172)',
    text => {
      const date = rowDate(text);
      expect(date).toBeInstanceOf(Date);
      expect(isRealDate(date)).toBe(false);
    },
  );

  it.each(['', null, undefined, 'ACME Store', '123456', '12:30'])(
    'reads %p, in no date\'s shape, as no date',
    text => {
      expect(rowDate(text)).toBeNull();
    },
  );
});
