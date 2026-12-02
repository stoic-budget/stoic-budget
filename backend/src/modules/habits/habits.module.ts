import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HabitPayee } from '../../entities/habit-payee.entity';
import { Tag } from '../../entities/tag.entity';
import { Transaction } from '../../entities/transaction.entity';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { HabitAutoTagSubscriber } from './habit-autotag.subscriber';
import { HabitsController } from './habits.controller';
import { HabitsService } from './habits.service';

/** A member's habits: private tags that remember payees (tags/habit-memory). */
@Module({
  imports: [
    TypeOrmModule.forFeature([Tag, Transaction, HabitPayee]),
    ExchangeRatesModule,
    WorkspaceCurrencyModule,
  ],
  controllers: [HabitsController],
  providers: [HabitsService, HabitAutoTagSubscriber],
})
export class HabitsModule {}
