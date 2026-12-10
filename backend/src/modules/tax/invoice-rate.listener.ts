import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { TaxSource } from '../../entities/transaction.entity';
import { MANUAL_RATE_SET, type ManualRateSetEvent } from '../exchange-rates/manual-rate.event';
import { syncInvoiceRows } from '../payables/invoice-payment-tax';

/** Rows paying an invoice that waited for a rate get its VAT once the rate is entered. */
@Injectable()
export class InvoiceRateListener {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @OnEvent(MANUAL_RATE_SET)
  async rerun({ workspaceId }: ManualRateSetEvent): Promise<void> {
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT t.id FROM transactions t
        WHERE t.workspace_id = $1 AND NOT t.tax_locked
          AND t.tax_source = $2 AND t.tax_amount IS NULL
          AND EXISTS (SELECT 1 FROM payable_payments pp
                       WHERE pp.transaction_id = t.id AND pp.workspace_id = $1)`,
      [workspaceId, TaxSource.PARSED],
    );
    await syncInvoiceRows(
      this.dataSource.manager,
      workspaceId,
      rows.map(row => row.id),
    );
  }
}
