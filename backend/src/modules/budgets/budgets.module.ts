import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Budget } from '../../entities/budget.entity';
import { BudgetPeriodAlert } from '../../entities/budget-period-alert.entity';
import { Category } from '../../entities/category.entity';
import { Goal } from '../../entities/goal.entity';
import { Subscription } from '../../entities/subscription.entity';
import { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { Workspace } from '../../entities/workspace.entity';
import { AuditModule } from '../audit/audit.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PayPeriodModule } from '../pay-period/pay-period.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { BudgetCoverService } from './budget-cover.service';
import { BudgetEventsListener } from './budget-events.listener';
import { BudgetWithinLimitService } from './budget-within-limit.service';
import { BudgetsController } from './budgets.controller';
import { BudgetsService } from './budgets.service';
import { LeftToSpendService } from './left-to-spend.service';
import { StoicLedgerService } from './stoic/stoic-ledger.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Budget,
      BudgetPeriodAlert,
      Category,
      Goal,
      Subscription,
      SubscriptionCharge,
      Transaction,
      Wallet,
      Workspace,
    ]),
    NotificationsModule,
    ExchangeRatesModule,
    AuditModule,
    WorkspaceCurrencyModule,
    PayPeriodModule,
  ],
  controllers: [BudgetsController],
  providers: [
    BudgetsService,
    BudgetCoverService,
    BudgetWithinLimitService,
    BudgetEventsListener,
    StoicLedgerService,
    LeftToSpendService,
  ],
  exports: [BudgetsService, BudgetWithinLimitService, StoicLedgerService],
})
export class BudgetsModule {}
