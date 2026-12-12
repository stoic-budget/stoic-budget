import { afterEach, describe, expect, it, vi } from 'vitest';

const intl = Intl as unknown as { supportedValuesOf: (key: string) => string[] };
import { resolveTimeZoneOptions } from '@/app/settings/profile/profileHelpers';

describe('resolveTimeZoneOptions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('offers UTC first even when the runtime does not list it', () => {
    vi.spyOn(intl, 'supportedValuesOf').mockReturnValue(['Europe/Berlin', 'Asia/Tokyo']);

    expect(resolveTimeZoneOptions()).toEqual(['UTC', 'Europe/Berlin', 'Asia/Tokyo']);
  });

  it('does not repeat UTC when the runtime lists it', () => {
    vi.spyOn(intl, 'supportedValuesOf').mockReturnValue(['Asia/Tokyo', 'UTC']);

    expect(resolveTimeZoneOptions()).toEqual(['Asia/Tokyo', 'UTC']);
  });
});
