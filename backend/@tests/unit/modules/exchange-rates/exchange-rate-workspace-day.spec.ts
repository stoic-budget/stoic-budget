import type { Mock } from 'vitest';
import { EffectRuntime } from '@/common/effect/effect-runtime';
import { ExchangeRatesService } from '@/modules/exchange-rates/exchange-rates.service';

const effects = new EffectRuntime();
afterAll(() => effects.onModuleDestroy());

const AHEAD_ZONE = 'Pacific/Kiritimati';
/** 23:30 UTC on the 29th is already the 30th at UTC+14. */
const NOW = new Date('2026-03-29T23:30:00Z');
const UTC_DAY = '2026-03-29';
const WORKSPACE_DAY = '2026-03-30';

function build(zone?: string) {
  const stored = { rate: '3.5', rateDate: '2026-03-27' };
  const repo = {
    // The exact day has no row; the latest on or before it does.
    findOne: vi.fn(async ({ where }: any) => (where.rateDate?.type === 'lessThanOrEqual' ? stored : null)),
    find: vi.fn().mockResolvedValue([]),
  } as any;
  const cache = { get: vi.fn().mockResolvedValue(undefined), set: vi.fn() } as any;
  const config = { get: vi.fn() } as any;
  const workspaces = {
    findOne: vi.fn(async () => ({ id: 'ws-1', settings: { timeZone: zone }, owner: null })),
  } as any;
  const service = new ExchangeRatesService(repo, cache, config, effects, undefined, undefined, workspaces);
  /** The days the stored table was asked for exactly (not "on or before"). */
  const askedDays = () =>
    (repo.findOne as Mock).mock.calls
      .map(([options]) => options.where.rateDate)
      .filter(day => day?.type !== 'lessThanOrEqual')
      .map(day => new Date(day).toISOString().slice(0, 10))
      .filter((day, index, days) => days.indexOf(day) === index);
  return { service, repo, askedDays };
}

describe('getRateQuote without a date', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    global.fetch = vi.fn(async () => new Response(null, { status: 404 })) as any;
  });
  afterEach(() => vi.useRealTimers());

  it('is asked for the workspace day, past the UTC cut', async () => {
    const { service, askedDays } = build(AHEAD_ZONE);
    await service.getRateQuote('USD', 'ILS', undefined, { workspaceId: 'ws-1' });

    expect(askedDays()).toEqual([WORKSPACE_DAY]);
  });

  it('is the UTC day when the workspace is on UTC', async () => {
    const { service, askedDays } = build('UTC');
    await service.getRateQuote('USD', 'ILS', undefined, { workspaceId: 'ws-1' });

    expect(askedDays()).toEqual([UTC_DAY]);
  });

  it('is the UTC day without a workspace', async () => {
    const { service, askedDays } = build(AHEAD_ZONE);
    await service.getRateQuote('USD', 'ILS');

    expect(askedDays()).toEqual([UTC_DAY]);
  });

  it('falls back to the last published rate and asks no provider for a day not begun in UTC', async () => {
    const quote = await build(AHEAD_ZONE).service.getRateQuote('USD', 'ILS', undefined, {
      workspaceId: 'ws-1',
    });

    expect(quote).toMatchObject({ rate: 3.5, rateDate: '2026-03-27' });
    expect((global.fetch as Mock).mock.calls).toHaveLength(0);
  });

  it('still asks the provider for the UTC day itself', async () => {
    await build('UTC').service.getRateQuote('USD', 'ILS', undefined, { workspaceId: 'ws-1' });

    expect((global.fetch as Mock).mock.calls.length).toBeGreaterThan(0);
  });
});
