import { BadRequestException } from '@nestjs/common';
import { Budget } from '@/entities/budget.entity';
import { Goal } from '@/entities/goal.entity';
import { GoalItem } from '@/entities/goal-item.entity';
import { Subscription } from '@/entities/subscription.entity';
import { MoneyFitSubscriber } from '@/modules/wallets/money-fit.subscriber';

const subscriber = new MoneyFitSubscriber({ subscribers: [] } as never);
const insert = (entity: object) => subscriber.beforeInsert({ entity } as never);
const row = <T extends object>(type: new () => T, fields: Record<string, unknown>) =>
  Object.assign(new type(), fields);

describe('MoneyFitSubscriber (#1216)', () => {
  it('refuses a USD budget limit of 9.999, as the column used to round it away', () => {
    expect(() => insert(row(Budget, { limitAmount: 9.999, currency: 'USD' }))).toThrow(
      BadRequestException,
    );
    expect(() => insert(row(Budget, { limitAmount: 9.99, currency: 'USD' }))).not.toThrow();
  });

  it('takes the fils of a KWD goal, line and subscription', () => {
    expect(() => insert(row(Goal, { targetAmount: 9.999, currency: 'KWD' }))).not.toThrow();
    expect(() =>
      insert(row(GoalItem, { estimatedAmount: 1.001, actualAmount: null, currency: 'KWD' })),
    ).not.toThrow();
    expect(() => insert(row(Subscription, { amount: 3.125, currency: 'KWD' }))).not.toThrow();
    expect(() => insert(row(Subscription, { amount: 3.125, currency: 'USD' }))).toThrow(
      BadRequestException,
    );
  });

  it('ignores a float tail nobody typed and a four-decimal KWD value is refused', () => {
    expect(() => insert(row(Budget, { limitAmount: 12.350000000000001, currency: 'USD' }))).not.toThrow();
    expect(() => insert(row(Goal, { targetAmount: 1.0005, currency: 'KWD' }))).toThrow(
      BadRequestException,
    );
  });

  it('judges an update by the stored currency when the change does not name one', () => {
    const update = (limitAmount: number) =>
      subscriber.beforeUpdate({
        entity: row(Budget, { limitAmount }),
        databaseEntity: { currency: 'USD' },
      } as never);
    expect(() => update(5.555)).toThrow(BadRequestException);
    expect(() => update(5.5)).not.toThrow();
  });

  it('leaves JPY as it was: two decimals', () => {
    expect(() => insert(row(Budget, { limitAmount: 1500.5, currency: 'JPY' }))).not.toThrow();
  });
});
