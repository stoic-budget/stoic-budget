import { type EntityManager, In, IsNull, Not, type Repository } from 'typeorm';
import type { DashboardDataHealth } from '../../contracts';
import { BalanceSnapshot } from '../../entities/balance-snapshot.entity';
import { Budget } from '../../entities/budget.entity';
import { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { Goal } from '../../entities/goal.entity';
import { InvestmentHolding } from '../../entities/investment-holding.entity';
import { Payable, PayableStatus } from '../../entities/payable.entity';
import { Receipt } from '../../entities/receipt.entity';
import type { Statement } from '../../entities/statement.entity';
import { Subscription, SubscriptionStatus } from '../../entities/subscription.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { pendingReceiptsQuery } from '../review-inbox/review-queue.queries';

/**
 * What the workspace holds at all, whatever the dashboard's window: its newest
 * statement upload, and whether it has anything the dashboard shows. Only a
 * workspace with nothing gets the "upload your first statement" empty state
 * (#1754): one that only sends invoices, keeps an account with its opening
 * balance, owes a bill or holds shares never uploads, yet has figures to show.
 *
 * An upload settles it; without one the lookups below run one at a time and
 * stop at the first hit. Rows on a live statement are covered by the upload,
 * and every row left with a statement sits on one in the trash, which takes
 * its rows out of every figure: only rows with no statement are left to find.
 */
export async function dataPresence(
  statements: Repository<Statement>,
  workspaceId: string,
): Promise<Pick<DashboardDataHealth, 'lastUploadDate' | 'hasData'>> {
  const latestStatement = await statements.findOne({
    where: { workspaceId, deletedAt: IsNull() },
    order: { createdAt: 'DESC' },
    select: { createdAt: true },
  });
  if (latestStatement) {
    return { lastUploadDate: latestStatement.createdAt.toISOString(), hasData: true };
  }
  for (const lookup of createdWithoutUpload(statements.manager, workspaceId)) {
    if (await lookup()) {
      return { lastUploadDate: null, hasData: true };
    }
  }
  return { lastUploadDate: null, hasData: false };
}

/**
 * Everything a person can create before any upload that a dashboard card
 * shows, cheapest and most likely first; the receipts lookup, the one with a
 * subquery, goes last. Left out: what the dashboard never shows (an archived
 * bill, a closed account or crypto wallet, a cancelled subscription), a
 * subscription only detected (it outlives the statements it was found in), and
 * investment accounts with nothing in them (every workspace gets some seeded).
 */
function createdWithoutUpload(
  manager: EntityManager,
  workspaceId: string,
): Array<() => Promise<boolean>> {
  return [
    // Balances and net worth: an account's opening balance is money already.
    () => manager.getRepository(Wallet).exists({ where: { workspaceId, isActive: true } }),
    // Money owed, and invoices marked received with no row ("Just mark it").
    () =>
      manager
        .getRepository(Payable)
        .exists({ where: { workspaceId, status: Not(PayableStatus.ARCHIVED) } }),
    // Cash and invoice payments, approved receipts, goal purchases, balance checks.
    () =>
      manager.getRepository(Transaction).exists({ where: { workspaceId, statementId: IsNull() } }),
    () => manager.getRepository(Goal).exists({ where: { workspaceId } }),
    () => manager.getRepository(Budget).exists({ where: { workspaceId } }),
    // Shares, funds and metal lots: net worth counts them.
    () => manager.getRepository(InvestmentHolding).exists({ where: { workspaceId } }),
    // A home, a mortgage, a car or fixed assets typed on the balance sheet.
    () => hasTypedBalance(manager, workspaceId),
    () => manager.getRepository(CryptoWallet).exists({ where: { workspaceId, isActive: true } }),
    // Subscriptions the person added or kept.
    () =>
      manager.getRepository(Subscription).exists({
        where: {
          workspaceId,
          status: In([SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED]),
        },
      }),
    // A receipt waiting in Review, by the queue's own rule: the month close counts it.
    () => pendingReceiptsQuery(manager.getRepository(Receipt), workspaceId).getExists(),
  ];
}

/**
 * A balance line whose latest value is not zero. Older values are history: a
 * line set back to 0, like the crypto line once its last wallet is removed,
 * keeps them.
 */
function hasTypedBalance(manager: EntityManager, workspaceId: string): Promise<boolean> {
  return manager
    .getRepository(BalanceSnapshot)
    .createQueryBuilder('snapshot')
    .where('snapshot.workspaceId = :workspaceId', { workspaceId })
    .andWhere('snapshot.amount <> 0')
    .andWhere(query => {
      const later = query
        .subQuery()
        .select('1')
        .from(BalanceSnapshot, 'later')
        .where('later.workspaceId = snapshot.workspaceId')
        .andWhere('later.accountId = snapshot.accountId')
        .andWhere('later.snapshotDate > snapshot.snapshotDate')
        .getQuery();
      return `NOT EXISTS ${later}`;
    })
    .getExists();
}
