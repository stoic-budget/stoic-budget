import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MonthlyRecapService } from './monthly-recap.service';

@Injectable()
export class MonthlyRecapScheduler {
  private readonly logger = new Logger(MonthlyRecapScheduler.name);

  constructor(private readonly recap: MonthlyRecapService) {}

  /** Hourly, because "9:00 on the 1st" is a different moment in every time zone. */
  @Cron(CronExpression.EVERY_HOUR)
  async sweep(): Promise<void> {
    try {
      await this.recap.sendDue();
    } catch (error) {
      this.logger.error(
        'Monthly recap sweep failed',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
