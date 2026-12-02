import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type {
  TransactionCreatedEvent,
  TransactionsPostedEvent,
} from '../notifications/events/notification-events';
import { parseDateOnly } from './budget-period.util';
import { BudgetsService } from './budgets.service';

interface ImportCommittedEvent {
  workspaceId: string;
  actorId?: string;
  actorName?: string;
}

@Injectable()
export class BudgetEventsListener {
  private readonly logger = new Logger(BudgetEventsListener.name);

  constructor(private readonly budgetsService: BudgetsService) {}

  @OnEvent('import.committed')
  async handleImportCommitted(event: ImportCommittedEvent): Promise<void> {
    try {
      await this.budgetsService.checkBudgetAlerts(event.workspaceId);
    } catch (error) {
      this.logger.error(
        `Failed to check budget alerts for workspace ${event.workspaceId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /**
   * Rows that start counting — confirmed in Review or by an edit, or booked by
   * the bank — can push a budget over, in the period they are dated in: last
   * month's statement approved today speaks of last month (#663).
   */
  @OnEvent('transactions.posted')
  async handleTransactionsPosted(event: TransactionsPostedEvent): Promise<void> {
    try {
      await this.budgetsService.checkAlertsForRows(event.workspaceId, event.transactionIds);
    } catch (error) {
      this.logger.error(
        `Failed to check budget alerts for workspace ${event.workspaceId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /**
   * A single new row (a manual expense, a scan, a payment) can push a budget
   * over too; until now only imports were checked.
   */
  @OnEvent('transaction.created')
  async handleTransactionCreated(event: TransactionCreatedEvent): Promise<void> {
    try {
      await this.budgetsService.checkBudgetAlerts(
        event.workspaceId,
        event.categoryId ?? undefined,
        [parseDateOnly(event.transactionDate)],
      );
    } catch (error) {
      this.logger.error(
        `Failed to check budget alerts for workspace ${event.workspaceId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
