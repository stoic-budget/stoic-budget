import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationPreference } from '../../entities/notification-preference.entity';
import { User } from '../../entities/user.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import { CategoriesModule } from '../categories/categories.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PayPeriodModule } from '../pay-period/pay-period.module';
import { MonthlyRecapScheduler } from './monthly-recap.scheduler';
import { MonthlyRecapService } from './monthly-recap.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([NotificationPreference, User, WorkspaceMember]),
    CategoriesModule,
    DashboardModule,
    NotificationsModule,
    PayPeriodModule,
  ],
  providers: [MonthlyRecapService, MonthlyRecapScheduler],
  exports: [MonthlyRecapService],
})
export class MonthlyRecapModule {}
