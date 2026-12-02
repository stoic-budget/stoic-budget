import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type DataSource,
  type EntitySubscriberInterface,
  type InsertEvent,
  type UpdateEvent,
} from 'typeorm';
import { assertAmountsFitCurrency } from '../../common/utils/currency-amount-fit.util';
import { Budget } from '../../entities/budget.entity';
import { Goal } from '../../entities/goal.entity';
import { GoalItem } from '../../entities/goal-item.entity';
import { Subscription } from '../../entities/subscription.entity';

/**
 * The money columns are four decimals wide now, so a typed 9.999 USD would be
 * kept as 9.9990 where the column used to round it to 10.00. A budget limit,
 * goal target, goal line or subscription price finer than its currency's
 * amount scale is refused instead (#1216). Rows in a two-decimal currency
 * behave as they always did for every value they could hold.
 *
 * A seatbelt for entity saves only: `save()` and `insert()` of class instances.
 * A query-builder `update()` or a plain-object insert skips it, so such a path
 * rounds with `roundToScale` itself (as `goal-transaction-link` does).
 */
const MONEY_FIELDS = new Map<Function, string[]>([
  [Budget, ['limitAmount']],
  [Goal, ['targetAmount']],
  [GoalItem, ['estimatedAmount', 'actualAmount']],
  [Subscription, ['amount']],
]);

@Injectable()
export class MoneyFitSubscriber implements EntitySubscriberInterface {
  constructor(@InjectDataSource() dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  beforeInsert(event: InsertEvent<object>): void {
    this.check(event.entity, event.entity);
  }

  beforeUpdate(event: UpdateEvent<object>): void {
    this.check(event.entity, event.databaseEntity);
  }

  private check(entity: object | undefined, stored: object | undefined): void {
    const fields = entity && MONEY_FIELDS.get(entity.constructor);
    if (!(entity && fields)) {
      return;
    }
    const row = entity as Record<string, unknown>;
    const currency = (row.currency ?? (stored as Record<string, unknown> | undefined)?.currency) as
      | string
      | undefined;
    for (const field of fields) {
      const value = row[field];
      if (value !== undefined && value !== null) {
        // toPrecision drops a float tail (12.350000000000001) the user never typed.
        assertAmountsFitCurrency([Number(Number(value).toPrecision(12))], currency, field);
      }
    }
  }
}
