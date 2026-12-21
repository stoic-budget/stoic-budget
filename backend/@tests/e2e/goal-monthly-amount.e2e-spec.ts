import { ForecastResponse, GoalPlanResponse, PaycheckPlanResponse } from '../../src/contracts';
import { PayPeriodService } from '../../src/modules/pay-period/pay-period.service';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail } from './helpers/e2e-app';

const TRIP = 'Example Trip';
const TYRES = 'Example Tyres';
const PHONE = 'Example Phone';

const pad = (value: number) => String(value).padStart(2, '0');
const dayOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * What a goal needs a month is one figure: its own page, the forecast and the
 * pay-day plan say the same, and the forecast's contributions add up to what
 * is left. With calendar months and with months that start on another day.
 */
describe('Monthly amount of a goal (e2e)', () => {
  const email = `goal-monthly-${Date.now()}@example.com`;
  const now = new Date();
  const today = dayOf(now);
  // Seven calendar months, this one counted.
  const target = dayOf(new Date(now.getFullYear(), now.getMonth() + 7, 0));
  let ctx: ContractApp;
  let tripId: string;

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
    tripId = await goal(TRIP, 6000, target);
  });

  afterAll(async () => {
    await deleteUserByEmail(ctx.dataSource, email);
    await ctx.app.close();
  });

  async function goal(name: string, targetAmount: number, targetDate: string): Promise<string> {
    const created = await ctx
      .call('post', '/goals', { name, targetAmount, currency: 'USD', targetDate })
      .expect(201);
    return created.body.id;
  }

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
    const { plan, forecast, periods } = await screens(tripId, TRIP);

    expect(plan.monthsLeft).toBe(forecast.length);
    expect(forecast[0]).toEqual([today, -(plan.requiredPerMonth ?? 0)]);
    expect(forecast.every(([date]) => date >= today && date <= target)).toBe(true);
    expect(total(forecast)).toBeCloseTo(6000, 2);
    // Each of the plan's months holds one contribution, the running one too.
    expect(periods.map(period => period.own.length)).toEqual([1, 1, 1, 1]);
    expect(periods[0].own).toEqual([forecast[0]]);
    expect(periods[0].safeToSpend).toBeCloseTo(10000 - (plan.requiredPerMonth ?? 0), 2);
    await setMonthStart(1);
  });

  it('spreads what is left again once this month is paid in, and never asks for it twice', async () => {
    const before = await screens(tripId, TRIP);
    expect(before.plan.requiredPerMonth).toBe(857.14);
    await ctx.call('post', `/goals/${tripId}/contributions`, { amount: 857.14 }).expect(201);
    const { plan, forecast } = await screens(tripId, TRIP);

    expect(plan.requiredPerMonth).toBe(734.69);
    expect(forecast[0]).toEqual([today, -734.69]);
    expect(total(forecast)).toBeCloseTo(6000 - 857.14, 2);
  });

  it('asks the whole rest today for a goal due today, as its page does', async () => {
    const { safe } = await screens(tripId, TRIP);
    const id = await goal(TYRES, 400, today);
    const after = await screens(id, TYRES);

    expect(after.plan).toMatchObject({ monthsLeft: 1, requiredPerMonth: 400 });
    expect(after.forecast).toEqual([[today, -400]]);
    expect(after.periods[0].own).toEqual([[today, -400]]);
    expect(after.safe).toBeCloseTo((safe ?? 0) - 400, 2);
  });

  it('names the rate of a goal due today', async () => {
    await ctx.call('post', '/exchange-rates/manual', { from: 'ZZY', to: 'USD', rate: 2 }).expect(201);
    await ctx
      .call('post', '/goals', { name: PHONE, targetAmount: 100, currency: 'ZZY', targetDate: today })
      .expect(201);
    const plan = await ctx.answer(PaycheckPlanResponse, ctx.call('get', '/forecast/paychecks'));

    expect(plan.rates).toContainEqual({ currency: 'ZZY', rate: 2, rateDate: today });
    expect(plan.periods[0].items).toContainEqual(
      expect.objectContaining({ label: PHONE, amount: -200 }),
    );
  });
});
