import type { Repository } from 'typeorm';
import { appDefaultCurrency } from '../../common/utils/currency.util';
import type { InvestmentHolding } from '../../entities/investment-holding.entity';
import type { Workspace } from '../../entities/workspace.entity';
import type { SecurityPricesService } from './security-prices.service';

/** The workspace's currency as a three-letter code; KZT when it has none that reads as one. */
export async function workspaceCurrencyOf(
  workspaces: Repository<Workspace>,
  workspaceId: string,
  given?: string | null,
): Promise<string> {
  // A code the caller gave is its own; only a missing one is the workspace's.
  if (given?.trim()) return given.trim().toUpperCase();
  const workspace = await workspaces.findOne({
    where: { id: workspaceId },
    select: { currency: true },
  });
  const normalized = String(workspace?.currency || '')
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : appDefaultCurrency();
}

/** How the daily closes of these holdings' symbols are doing, for this workspace. */
export async function priceHealthOf(
  prices: SecurityPricesService | undefined,
  workspaceId: string,
  holdings: InvestmentHolding[],
) {
  const symbols = holdings.flatMap(holding => (holding.symbol ? [holding.symbol] : []));
  return (await prices?.healthFor(workspaceId, symbols)) ?? new Map();
}

/**
 * Accounts whose value can have moved since their last snapshot: one a fresh
 * quote landed in, or one holding a price in another currency, whose rate
 * moves (#696). The rest would write the same figure and an audit entry daily.
 */
export function movedAccounts(
  holdings: InvestmentHolding[],
  quoted: Set<string>,
  currency: string,
): Set<string> {
  const moves = (holding: InvestmentHolding) =>
    quoted.has(holding.id) || (holding.priceCurrency || currency).toUpperCase() !== currency;
  return new Set(holdings.filter(moves).map(holding => holding.accountId));
}
