import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdempotencyService } from '../../common/services/idempotency.service';
import { Goal, GoalContribution } from '../../entities';
import { Budget } from '../../entities/budget.entity';
import { DataEntry } from '../../entities/data-entry.entity';
import { GoalItem } from '../../entities/goal-item.entity';
import { IdempotencyKey } from '../../entities/idempotency-key.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { Workspace } from '../../entities/workspace.entity';
import { AuditModule } from '../audit/audit.module';
import { CategoriesModule } from '../categories/categories.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { PayPeriodModule } from '../pay-period/pay-period.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { GoalContributionFollowSubscriber } from './goal-contribution-follow.subscriber';
import { GoalCoversService } from './goal-covers.service';
import { GoalFlowService } from './goal-flow.service';
import { GoalItemsService } from './goal-items.service';
import { GoalPaceService } from './goal-pace.service';
import { GoalPlanService } from './goal-plan.service';
import { GoalProgressService } from './goal-progress.service';
import { GoalPurchaseController } from './goal-purchase.controller';
import { GoalPurchaseInterceptor } from './goal-purchase.interceptor';
import { GoalPurchaseService } from './goal-purchase.service';
import { GoalTransactionLinkController } from './goal-transaction-link.controller';
import { GoalTransactionLinkService } from './goal-transaction-link.service';
import { GoalsController } from './goals.controller';
import { GoalsService } from './goals.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Goal,
      GoalContribution,
      GoalItem,
      Budget,
      Transaction,
      DataEntry,
      Workspace,
      Wallet,
      IdempotencyKey,
    ]),
    CategoriesModule,
    ExchangeRatesModule,
    AuditModule,
    WorkspaceCurrencyModule,
    PayPeriodModule,
  ],
  controllers: [GoalsController, GoalTransactionLinkController, GoalPurchaseController],
  providers: [
    GoalsService,
    GoalFlowService,
    GoalItemsService,
    GoalPlanService,
    GoalPaceService,
    GoalCoversService,
    GoalTransactionLinkService,
    GoalProgressService,
    GoalPurchaseService,
    GoalPurchaseInterceptor,
    GoalContributionFollowSubscriber,
    IdempotencyService,
  ],
  exports: [
    GoalsService,
    GoalFlowService,
    GoalItemsService,
    GoalPlanService,
    GoalPaceService,
    GoalCoversService,
    GoalTransactionLinkService,
  ],
})
export class GoalsModule {}
