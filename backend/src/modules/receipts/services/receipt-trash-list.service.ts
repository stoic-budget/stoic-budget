import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import type { ReceiptTrashPage, ReceiptTrashQuery } from '../../../contracts';
import { Receipt } from '../../../entities/receipt.entity';
import { readableReceiptWhere } from '../../statements/document-visibility';
import { receiptPurgeDate, receiptTrashTtlDays } from '../receipt-trash-ttl';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/**
 * The receipt trash, as the Documents list reads receipts: every receipt of the
 * workspace (receipts have no owner-only view), newest delete first. Whether an
 * expense will be tried again on restore comes from the ids kept on the receipt;
 * nothing is undone to find out.
 */
@Injectable()
export class ReceiptTrashListService {
  constructor(
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
  ) {}

  async list(
    workspaceId: string,
    query: ReceiptTrashQuery,
    viewerMemberId: string | null,
  ): Promise<ReceiptTrashPage> {
    const limit = Math.min(Number(query.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
    const offset = Number(query.offset ?? 0);
    const [rows, total] = await this.receiptRepository.findAndCount({
      where: {
        workspaceId,
        deletedAt: Not(IsNull()),
        id: await readableReceiptWhere(this.receiptRepository, workspaceId, viewerMemberId),
      },
      withDeleted: true,
      order: { deletedAt: 'DESC', id: 'ASC' },
      take: limit,
      skip: offset,
    });
    const ttlDays = receiptTrashTtlDays();
    return {
      receipts: rows.map(receipt => ({
        id: receipt.id,
        subject: receipt.subject,
        sender: receipt.sender,
        source: receipt.source,
        vendor: receipt.parsedData?.vendor ?? null,
        amount: receipt.parsedData?.amount ?? null,
        currency: receipt.parsedData?.currency ?? null,
        date: receipt.parsedData?.date ?? null,
        receivedAt: receipt.receivedAt.toISOString(),
        deletedAt: (receipt.deletedAt as Date).toISOString(),
        purgesAt: receiptPurgeDate(receipt.deletedAt as Date, ttlDays).toISOString(),
        hadExpense: (receipt.trashedExpenseAuditIds?.length ?? 0) > 0,
      })),
      total,
      limit,
      offset,
    };
  }
}
