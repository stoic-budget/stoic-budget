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
    // Shown in USD: a row with no currency is still in the workspace's own, KZT.
    const convert = await loadDayConverter(
      { getRateOrNull, workspaceCurrency: async () => 'KZT' } as any,
      'USD',
      [{ currency: '' }],
      'ws-1',
      'UTC',
    );

    // KZT -> USD at the stub's rate of 2; read as USD it would stay 100.
    expect(convert(100, '', undefined)).toBe(200);
    expect(convert(100, null, undefined)).toBe(200);
    expect(convert.missing).toEqual([]);
  });

  it('keeps a code that is not a currency, which has no rate, instead of reading it as the workspace currency', async () => {
    const getRateOrNull = vi.fn(async (from: string) => (from === 'USDT' ? null : 2));
    const convert = await loadDayConverter(
      { getRateOrNull, workspaceCurrency: async () => 'KZT' } as any,
      'KZT',
      [{ currency: 'USDT' }],
      'ws-1',
      'UTC',
    );

    // Not priced as the workspace currency: no lookup is made as KZT, and the code is named.
    expect(getRateOrNull.mock.calls.map(call => call[0])).not.toContain('KZT');
    expect(convert(100, 'USDT', undefined)).toBe(0);
    expect(convert.missing).toEqual(['USDT']);
  });
});
