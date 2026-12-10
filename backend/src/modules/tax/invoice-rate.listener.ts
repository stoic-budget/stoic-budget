import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { MANUAL_RATE_SET, type ManualRateSetEvent } from '../exchange-rates/manual-rate.event';
import { refreshInvoiceRows, workspacesWithWaitingRows } from './waiting-invoice-rows';

/**
 * Rows paying an invoice get their VAT once their rate exists: when one is entered by hand (which
 * also redoes the unfiled rows a mistyped rate was applied to), and hourly for a provider's rate.
 */
@Injectable()
export class InvoiceRateListener {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @OnEvent(MANUAL_RATE_SET)
  async rerun({ workspaceId }: ManualRateSetEvent): Promise<void> {
    await refreshInvoiceRows(this.dataSource.manager, workspaceId, { rateChanged: true });
  }

  @Cron('20 * * * *')
  async sweep(): Promise<void> {
    for (const workspaceId of await workspacesWithWaitingRows(this.dataSource.manager)) {
      await refreshInvoiceRows(this.dataSource.manager, workspaceId);
    }
  }
}
