import { ForecastResponse, GoalPlanResponse, PaycheckPlanResponse } from '../../src/contracts';
import { PayPeriodService } from '../../src/modules/pay-period/pay-period.service';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail } from './helpers/e2e-app';

const TRIP = 'Example Trip';
const TYRES = 'Example Tyres';
const PHONE = 'Example Phone';
const SHED = 'Example Shed';
const LAMP = 'Example Lamp';
const DESK = 'Example Desk';

const pad = (value: number) => String(value).padStart(2, '0');
const dayOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * What a goal needs a month is one figure: its own page, the forecast and the
 * pay-day plan say the same, and the forecast's contributions add up to what
 * is left. With calendar months and with months that start on another day.
 * Each case makes its own goals; they and the month rule are undone after it.
 */
describe('Monthly amount of a goal (e2e)', () => {
  const email = `goal-monthly-${Date.now()}@example.com`;
  const now = new Date();
  const today = dayOf(now);
  // Seven calendar months, this one counted.
  const target = dayOf(new Date(now.getFullYear(), now.getMonth() + 7, 0));
  const lastDayOfMonth = dayOf(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  let ctx: ContractApp;
  let created: string[] = [];

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
    await ctx.call('patch', `/workspaces/${ctx.owner.workspaceId}`, { currency: 'USD' }).expect(200);
    await ctx
      .call('post', '/wallets', {
        name: 'Checking',
        type: 'checking',
        currency: 'USD',
        initialBalance: 10000,
      })
      .expect(201);
  });

  afterEach(async () => {
    for (const id of created) await ctx.call('delete', `/goals/${id}`).expect(200);
    created = [];
    await setMonthStart(1);
  });

  afterAll(async () => {
    await deleteUserByEmail(ctx.dataSource, email);
    await ctx.app.close();
  });

  async function goal(
    name: string,
    targetAmount: number,
    targetDate: string,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const body = { name, targetAmount, currency: 'USD', targetDate, ...extra };
    const { id } = (await ctx.call('post', '/goals', body).expect(201)).body;
    created.push(id);
    return id;
  }

  const pay = (id: string, amount: number, contributionDate?: string) =>
    ctx.call('post', `/goals/${id}/contributions`, { amount, contributionDate }).expect(201);

  async function screens(id: string, name: string) {
    const plan = await ctx.answer(GoalPlanResponse, ctx.call('get', `/goals/${id}/plan`));
    const forecast = await ctx.answer(ForecastResponse, ctx.call('get', '/forecast?days=365'));
    const paychecks = await ctx.answer(PaycheckPlanResponse, ctx.call('get', '/forecast/paychecks'));
    const amounts = (items: ReadonlyArray<{ date: string; label: string; amount: number }>) =>
      items.filter(item => item.label === name).map(item => [item.date, item.amount] as const);
    return {
      plan,
      forecast: amounts(forecast.events),
      safe: forecast.safeToSpend.amount,
      periods: paychecks.periods.map(period => ({ ...period, own: amounts(period.items) })),
    };
  }

  const total = (events: ReadonlyArray<readonly [string, number]>) =>
    events.reduce((sum, [, amount]) => sum - amount, 0);

  const setMonthStart = async (day: number) => {
    await ctx.dataSource.query(`UPDATE workspaces SET settings = $2 WHERE id = $1`, [
      ctx.owner.workspaceId,
      { monthStart: { kind: 'day', day } },
    ]);
    ctx.app.get(PayPeriodService).forget({ workspaceId: ctx.owner.workspaceId });
  };

  it.each([1, 15, 25])('is one figure everywhere when months start on day %i', async day => {
    await setMonthStart(day);
    const plans = () => ctx.answer(PaycheckPlanResponse, ctx.call('get', '/forecast/paychecks'));
    const before = (await plans()).periods[0].safeToSpend ?? 0;
    const id = await goal(TRIP, 6000, target);
    const { plan, forecast, periods } = await screens(id, TRIP);

    expect(plan.monthsLeft).toBe(forecast.length);
    expect(forecast[0]).toEqual([today, -(plan.requiredPerMonth ?? 0)]);
    expect(forecast.every(([date]) => date >= today && date <= target)).toBe(true);
    expect(total(forecast)).toBeCloseTo(6000, 2);
    // Each of the plan's months holds one contribution, the running one too.
    expect(periods.map(period => period.own.length)).toEqual([1, 1, 1, 1]);
    expect(periods[0].own).toEqual([forecast[0]]);
    expect(periods[0].safeToSpend).toBeCloseTo(before - (plan.requiredPerMonth ?? 0), 2);
  });

  // What this month still asks is its sum less what is in, on a goal of 6,000 over seven months.
  it.each([
    ['a part of it', [400], { perMonth: 857.14, now: 457.14 }],
    ['all of it, in two goes', [400, 457.14], { perMonth: 857.14, now: 0 }],
    // 4,000 left over the six later months.
    ['more than it', [2000], { perMonth: 666.67, now: 0 }],
    // Net 400 this month.
    ['a withdrawal', [2000, -1600], { perMonth: 857.14, now: 457.14 }],
  ])('asks this month once: %s is in', async (_case, amounts, { perMonth, now: dueNow }) => {
    const id = await goal(TRIP, 6000, target);
    for (const amount of amounts) await pay(id, amount);
    const { plan, forecast, periods } = await screens(id, TRIP);

    expect(plan.requiredPerMonth).toBe(perMonth);
    expect(forecast.filter(([date]) => date === today)).toEqual(
      dueNow ? [[today, -dueNow]] : [],
    );
    expect(forecast.filter(([date]) => date > today)[0][1]).toBe(-perMonth);
    expect(total(forecast)).toBeCloseTo(plan.remaining ?? 0, 2);
    expect(periods[0].own).toEqual(forecast.filter(([date]) => date === today));
  });

  it('needs what is left in the last month, however much this month brought in', async () => {
    const id = await goal(DESK, 1700, lastDayOfMonth);
    await pay(id, 1200);
    const { plan, forecast, periods } = await screens(id, DESK);

    expect(plan).toMatchObject({ monthsLeft: 1, remaining: 500, requiredPerMonth: 500 });
    expect(forecast).toEqual([[today, -500]]);
    expect(periods[0].own).toEqual([[today, -500]]);
  });

  it('counts what a followed account gained this month, not what it opened with', async () => {
    const wallet = await ctx
      .call('post', '/wallets', {
        name: 'Rainy day',
        type: 'savings',
        currency: 'USD',
        initialBalance: 1000,
      })
      .expect(201);
    const id = await goal(SHED, 1700, target, { walletId: wallet.body.id });
    const { plan, forecast } = await screens(id, SHED);

    // 700 left over seven months: the 1,000 was there before.
    expect(plan.requiredPerMonth).toBe(100);
    expect(forecast[0]).toEqual([today, -100]);
    expect(total(forecast)).toBeCloseTo(700, 2);
  });

  it("counts as paid only what came in the workspace's own month", async () => {
    // A month that starts today (the 28th at the latest): the day before it is the month before.
    const start = new Date(now.getFullYear(), now.getMonth(), Math.min(now.getDate(), 28));
    const dayBefore = dayOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1));
    const id = await goal(LAMP, 800, target);
    await pay(id, 100, dayBefore);
    await setMonthStart(start.getDate());
    const earlier = await screens(id, LAMP);
    await pay(id, 20);
    const paid = await screens(id, LAMP);

    const share = Math.round((700 / (earlier.plan.monthsLeft ?? 0)) * 100) / 100;
    expect(earlier.plan.requiredPerMonth).toBe(share);
    expect(earlier.forecast[0]).toEqual([today, -share]);
    expect(paid.plan.requiredPerMonth).toBe(share);
    expect(paid.forecast[0][0]).toBe(today);
    expect(paid.forecast[0][1]).toBeCloseTo(20 - share, 2);
    expect(total(paid.forecast)).toBeCloseTo(680, 2);
  });

  it('asks the whole rest today for a goal due today, as its page does', async () => {
    const safe = (await ctx.answer(ForecastResponse, ctx.call('get', '/forecast?days=365')))
      .safeToSpend.amount;
    const id = await goal(TYRES, 400, today);
    const after = await screens(id, TYRES);

    expect(after.plan).toMatchObject({ monthsLeft: 1, requiredPerMonth: 400 });
    expect(after.forecast).toEqual([[today, -400]]);
    expect(after.periods[0].own).toEqual([[today, -400]]);
    expect(after.safe).toBeCloseTo((safe ?? 0) - 400, 2);
  });

  it('names the rate of a goal due today', async () => {
    await ctx.call('post', '/exchange-rates/manual', { from: 'ZZY', to: 'USD', rate: 2 }).expect(201);
    await goal(PHONE, 100, today, { currency: 'ZZY' });
    const plan = await ctx.answer(PaycheckPlanResponse, ctx.call('get', '/forecast/paychecks'));

    expect(plan.rates).toContainEqual({ currency: 'ZZY', rate: 2, rateDate: today });
    expect(plan.periods[0].items).toContainEqual(
      expect.objectContaining({ label: PHONE, amount: -200 }),
    );
  });
});
