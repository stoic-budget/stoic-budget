import type { Repository } from 'typeorm';
import type { Statement } from '../../entities/statement.entity';
import type { Wallet } from '../../entities/wallet.entity';
import type { LedgerAccountsService } from './ledger-accounts.service';

/**
 * The cash account of a statement's bank account. A statement that belongs to a card or a
 * loan opens it under Liabilities, like the wallet's own account (#1376).
 */
export async function statementAccountId(
  accounts: LedgerAccountsService,
  wallets: Repository<Wallet>,
  workspaceId: string,
  statement: Pick<Statement, 'walletId' | 'bankName' | 'accountNumber'>,
  currency: string,
): Promise<string> {
  const wallet = statement.walletId
    ? await wallets.findOne({
        where: { id: statement.walletId, workspaceId },
        select: { id: true, type: true },
      })
    : null;
  return accounts.statementCashAccountId(
    workspaceId,
    statement.bankName,
    statement.accountNumber,
    currency,
    wallet?.type,
  );
}
