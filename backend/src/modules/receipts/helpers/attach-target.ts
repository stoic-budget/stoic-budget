import type { EntityManager } from 'typeorm';
import { Receipt } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { ReceiptMatchService } from '../services/receipt-match.service';

/**
 * The bank row an approval attaches the receipt to: the one picked (`null` is
 * "a new expense"), else the stored suggestion. A suggestion stored before the
 * match left a scan's own row out may still name that row; it is not a bank
 * row to attach to.
 */
export function attachTarget(
  picked: string | null | undefined,
  receipt: Pick<Receipt, 'metadata'>,
  scanTransaction: Pick<Transaction, 'id'> | null,
): string | null {
  if (picked !== undefined) {
    return picked;
  }
  const suggested = receipt.metadata?.transactionMatch?.transactionIds ?? [];
  return suggested.find(id => id !== scanTransaction?.id) ?? null;
}

/**
 * `attachTarget`, with the suggestion worked out now when none is stored: one a
 * delete took away (its row read or converted again, #1884) or never computed.
 * Otherwise an approve that names no row (Review's one-click Approve, the MCP
 * tool) would book a second expense beside the row the receipt documents, as
 * if the receipt page had never been opened. Runs in the approve's transaction,
 * with the receipt locked; the suggestion is saved with the receipt.
 */
export async function attachTargetNow(
  manager: EntityManager,
  picked: string | null | undefined,
  receipt: Receipt,
  scanTransaction: Pick<Transaction, 'id'> | null,
): Promise<string | null> {
  if (picked === undefined && !receipt.metadata?.transactionMatch?.transactionIds?.length) {
    const matches = new ReceiptMatchService(
      manager.getRepository(Transaction),
      manager.getRepository(Receipt),
    );
    await matches.suggest(receipt);
  }
  return attachTarget(picked, receipt, scanTransaction);
}
