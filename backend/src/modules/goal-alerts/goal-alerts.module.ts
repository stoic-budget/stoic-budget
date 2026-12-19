import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Goal } from '../../entities';
import { GoalPaceAlert } from '../../entities/goal-pace-alert.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { GoalsModule } from '../goals/goals.module';
import { MonthlyRecapModule } from '../monthly-recap/monthly-recap.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { GoalAlertsScheduler } from './goal-alerts.scheduler';
import { GoalAlertsService } from './goal-alerts.service';

/**
 * Apart from GoalsModule because NotificationsModule reaches that one back
 * through Telegram; goals only emit `goal.changed`.
 * It also brings the monthly recap in: both are notification schedulers, and
 * app.module.ts has no room left to grow.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Goal, GoalPaceAlert, Transaction, Workspace]),
    ExchangeRatesModule,
    GoalsModule,
    MonthlyRecapModule,
    NotificationsModule,
  ],
  providers: [GoalAlertsService, GoalAlertsScheduler],
  exports: [GoalAlertsService],
})
export class GoalAlertsModule {}
