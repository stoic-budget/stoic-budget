import { afterEach, describe, expect, it } from 'vitest';
import { normalizeDateInput } from '../(main)/statements/[id]/edit/editHelpers';
import { inputDay } from './date-input';

describe('inputDay: what a date input is filled with', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });

  it('keeps the day a value with no zone names, east of Greenwich too', () => {
    process.env.TZ = 'Europe/Berlin';
    expect(inputDay('March 5, 2026')).toBe('2026-03-05');
    expect(inputDay('2026-03-05T00:30:00')).toBe('2026-03-05');
    expect(normalizeDateInput('March 5, 2026')).toBe('2026-03-05');
  });

  it('keeps an ISO day and a zoned instant as written, west of Greenwich too', () => {
    process.env.TZ = 'America/New_York';
    expect(inputDay('2026-03-05')).toBe('2026-03-05');
    expect(inputDay('2026-03-05T00:00:00.000Z')).toBe('2026-03-05');
  });

  it('is empty for what is no date', () => {
    expect(inputDay('soon')).toBe('');
  });
});
