import type { Repository } from 'typeorm';
import { countedSql } from '../../common/utils/counted-transactions.util';
import type { Transaction } from '../../entities/transaction.entity';

/**
 * What was paid into the crypto line between two days, less what was taken out: the crypto legs of
 * moves whose other side is cash or an investment account. The cash line never reads a crypto
 * wallet's rows, so without these a purchase of coins looks like money spent and the coins like
 * growth. Coins that simply arrive or leave have no other side here and stay the line's own doing.
 */
export async function cryptoPaidIn(
  transactions: Repository<Transaction>,
  workspaceId: string,
  from: string,
  to: string,
): Promise<Array<{ accountId: string; currency: string; total: string }>> {
  const rows = await transactions
    .createQueryBuilder('t')
    .select(
      `(SELECT line.id FROM balance_accounts line
         WHERE line.workspace_id = :workspaceId AND line.account_kind = 'crypto'
         ORDER BY line.created_at LIMIT 1)`,
      'accountId',
    )
    .addSelect('t.currency', 'currency')
    .addSelect('COALESCE(SUM(COALESCE(t.credit, 0) - COALESCE(t.debit, 0)), 0)', 'total')
    .where('t.workspace_id = :workspaceId', { workspaceId })
    .andWhere('t.crypto_wallet_id IS NOT NULL AND t.wallet_id IS NULL')
    .andWhere(countedSql('t'))
    .andWhere('t.transaction_date > :from', { from })
    .andWhere('t.transaction_date <= :to', { to })
    .andWhere(
      `(t.transfer_pair_kind = 'investment' OR EXISTS (
        SELECT 1 FROM transactions other
         WHERE other.workspace_id = t.workspace_id
           AND other.transfer_pair_id = t.transfer_pair_id
           AND other.id <> t.id
           AND (other.crypto_wallet_id IS NULL OR other.wallet_id IS NOT NULL)
           AND ${countedSql('other')}))`,
    )
    .groupBy('t.currency')
    .getRawMany<{ accountId: string | null; currency: string; total: string }>();
  return rows.filter((row): row is typeof row & { accountId: string } => Boolean(row.accountId));
}
