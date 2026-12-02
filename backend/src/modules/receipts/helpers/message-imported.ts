import type { Repository } from 'typeorm';
import type { Receipt } from '../../../entities/receipt.entity';

/**
 * A mail already became a receipt in this workspace. A receipt in the trash
 * counts: its message id is still taken, so the mail is not imported twice.
 */
export async function messageAlreadyImported(
  receipts: Repository<Receipt>,
  workspaceId: string,
  messageId: string,
): Promise<boolean> {
  return receipts.exists({ where: { workspaceId, messageId }, withDeleted: true });
}
