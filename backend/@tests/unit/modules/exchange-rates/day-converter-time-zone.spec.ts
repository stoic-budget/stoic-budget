import { loadDayConverter } from '@/modules/exchange-rates/day-converter';

/** The day a row without a day is priced at: the one the rate lookup is asked for. */
async function dayAsked(timeZone?: string) {
  const getRateOrNull = vi.fn(async () => 1);
  await loadDayConverter(
    { getRateOrNull } as any,
    'EUR',
    [{ currency: 'USD' }],
    'ws-1',
    timeZone,
  );
  return (getRateOrNull.mock.calls as unknown as unknown[][]).map(call => call.join('|'));
}

describe('loadDayConverter today', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-29T23:30:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('is the UTC day without a zone', async () => {
    expect((await dayAsked()).join()).toContain('2026-03-29');
  });

  it('is the workspace day with one, past the UTC cut', async () => {
    const asked = (await dayAsked('Europe/Berlin')).join();
    expect(asked).toContain('2026-03-30');
    expect(asked).not.toContain('2026-03-29');
  });

  it('is the workspace day the service reports when the caller passes no zone', async () => {
    const getRateOrNull = vi.fn(async () => 1);
    const workspaceTimeZone = vi.fn(async () => 'Europe/Berlin');
    await loadDayConverter(
      { getRateOrNull, workspaceTimeZone } as any,
      'EUR',
      [{ currency: 'USD' }],
      'ws-1',
    );
    const asked = (getRateOrNull.mock.calls as unknown as unknown[][]).map(c => c.join('|')).join();

    expect(workspaceTimeZone).toHaveBeenCalledWith('ws-1');
    expect(asked).toContain('2026-03-30');
  });

  it('reads a row with no currency as the workspace currency, as the pay-period plan does', async () => {
    const getRateOrNull = vi.fn(async () => 2);
    const convert = await loadDayConverter(
      { getRateOrNull } as any,
      'KZT',
      [{ currency: '' }],
      'ws-1',
      'UTC',
    );

    expect(convert(100, '', '2026-03-01')).toBe(100);
    expect(convert(100, null, undefined)).toBe(100);
    expect(convert.missing).toEqual([]);
  });
});
