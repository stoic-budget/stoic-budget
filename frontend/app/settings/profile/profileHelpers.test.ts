import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTimeZoneOptions } from '@/app/settings/profile/profileHelpers';

describe('resolveTimeZoneOptions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('offers UTC first even when the runtime does not list it', () => {
    vi.spyOn(Intl as never, 'supportedValuesOf').mockReturnValue(['Europe/Berlin', 'Asia/Tokyo'] as never);

    expect(resolveTimeZoneOptions()).toEqual(['UTC', 'Europe/Berlin', 'Asia/Tokyo']);
  });

  it('does not repeat UTC when the runtime lists it', () => {
    vi.spyOn(Intl as never, 'supportedValuesOf').mockReturnValue(['Asia/Tokyo', 'UTC'] as never);

    expect(resolveTimeZoneOptions()).toEqual(['Asia/Tokyo', 'UTC']);
  });
});
