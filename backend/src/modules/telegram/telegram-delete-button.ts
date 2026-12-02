import type { ReceiptsService } from '../receipts/receipts.service';
import type { StatementsService } from '../statements/statements.service';
import type { TelegramMessageKey } from './telegram-translations';

/**
 * Deletes what a bot reply's delete button stands for, and answers the reply
 * to send. Deleting a receipt moves it to the trash and takes the expense its
 * approval booked, and the reply says so.
 */
export async function deleteFromButton(
  {
    kind,
    id,
    workspaceId,
    userId,
  }: { kind: string; id: string; workspaceId: string; userId: string },
  services: { receipts?: ReceiptsService; statements: StatementsService },
): Promise<TelegramMessageKey> {
  if (kind !== 'rcpt') {
    await services.statements.remove(id, userId, workspaceId);
    return 'deleted';
  }
  if (!services.receipts) throw new Error('Receipts are not available');
  const { expenseDeleted } = await services.receipts.delete(id, workspaceId, userId);
  return expenseDeleted ? 'receipt_trashed_with_expense' : 'receipt_trashed';
}
