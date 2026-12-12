import { toDateOnly } from '@/modules/payees/payee-flows';
import { pinZone } from '../../pin-zone';

describe.each(['Europe/Berlin', 'UTC', 'America/New_York'])('payee days in %s', zone => {
  pinZone(zone);

  it('keeps the day of a date column, read raw or as text', () => {
    // A raw query hands a `date` back as local midnight of that day.
    expect(toDateOnly(new Date(2026, 2, 1))).toBe('2026-03-01');
    expect(toDateOnly('2026-03-01')).toBe('2026-03-01');
    expect(toDateOnly(null)).toBeNull();
  });
});
