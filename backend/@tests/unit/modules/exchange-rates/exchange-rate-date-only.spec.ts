import { toDateOnly } from '@/modules/exchange-rates/exchange-rate-day';

describe('toDateOnly: the day a rate is asked for', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });

  it('keeps the day a date string with no zone names, east of UTC too', () => {
    process.env.TZ = 'Pacific/Kiritimati';
    expect(toDateOnly('March 27, 2026')).toBe('2026-03-27');
  });

  it('takes a Date as the UTC day it was written as', () => {
    expect(toDateOnly(new Date('2026-03-27T00:00:00Z'))).toBe('2026-03-27');
  });
});
