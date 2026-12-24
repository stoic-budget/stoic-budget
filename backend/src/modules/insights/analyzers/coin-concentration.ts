import { roundToDecimals } from '../../../common/utils/money.util';
import type { NetWorthResponse } from '../../../contracts';
import { RiskLevel } from '../../../entities/balance-account.entity';
import { InsightCategory, InsightSeverity, InsightType } from '../../../entities/insight.entity';
import type { CryptoHoldingsService } from '../../crypto/crypto-holdings.service';
import type { InsightCandidate } from './analyzer.interface';
import { endOfMonth } from './month-bounds';
import { COIN_CONCENTRATION_SHARE, concentratedCoin } from './wealth-signals';

/**
 * One coin worth half or more of everything the household owns: the assets
 * net worth shows, with no line counted below zero. It states the
 * fact and nothing else: what to do with it is the person's call. Where it
 * fires, a risky-allocation card that is only about the coins gives way to it
 * (see `chooseAdviceCards` and `riskyOutsideCrypto`).
 *
 * Prices are only asked for when the crypto line alone is half of the assets:
 * below that no single coin can be.
 */
export async function coinConcentrationAdvice(
  cryptoHoldingsService: CryptoHoldingsService,
  netWorth: NetWorthResponse,
  workspaceId: string,
  now: Date,
): Promise<InsightCandidate | null> {
  // An overdrawn account is a debt, not less of what is owned: left in, it would
  // shrink the total and lift one coin above everything there is.
  const overdrawn = netWorth.assetLines.reduce(
    (sum, line) => sum + Math.min(0, line.amount ?? 0),
    0,
  );
  const assetsTotal = netWorth.assetsTotal === null ? null : netWorth.assetsTotal - overdrawn;
  const cryptoOnSheet = netWorth.byAssetClass.find(item => item.key === 'crypto')?.amount ?? 0;
  if (
    assetsTotal === null ||
    !(assetsTotal > 0) ||
    cryptoOnSheet / assetsTotal < COIN_CONCENTRATION_SHARE
  ) {
    return null;
  }

  const holdings = await cryptoHoldingsService.getHoldings(workspaceId, netWorth.currency);
  const coin = concentratedCoin({
    // Without a USD rate every value is null, so that case needs no line of its own.
    coins: holdings.holdings,
    unpricedCoins: holdings.unpriced.length,
    cryptoOnSheet,
    assetsTotal,
  });
  if (!coin) {
    return null;
  }

  return {
    type: InsightType.COIN_CONCENTRATION,
    category: InsightCategory.PATTERN,
    severity: InsightSeverity.WARN,
    messageKey: 'pattern.coin_concentration',
    messageParams: {
      coin: coin.asset,
      // Never rounded up to the line it has not reached; the nudge keeps 0.58 at 58,
      // which floating point holds as 57.999….
      percent: Math.floor(coin.share * 100 + 1e-9),
    },
    // Another coin taking the lead is another fact, with a card of its own.
    deduplicationKey: `financial:coin_concentration:${workspaceId}:${coin.asset}`,
    data: {
      // Level with the risky-allocation card it stands in for.
      priority: 62,
      asset: coin.asset,
      share: roundToDecimals(coin.share, 4),
      threshold: COIN_CONCENTRATION_SHARE,
      assetsTotal,
    },
    expiresAt: endOfMonth(now),
  };
}

/**
 * The medium and high risk share of all assets once the crypto lines are left
 * out, in the same percent as `riskyPercent`. At or under the risky card's
 * threshold, that card says nothing the coin card does not: the coins are what
 * make it fire. Unknown while the total is.
 */
export function riskyOutsideCrypto(
  netWorth: Pick<NetWorthResponse, 'assetsTotal' | 'assetLines' | 'groups'>,
): number | null {
  const total = netWorth.assetsTotal;
  if (total === null || !(total > 0)) {
    return null;
  }
  const crypto = new Set(
    netWorth.groups.find(group => group.key === 'crypto')?.lines.map(line => line.id) ?? [],
  );
  const risky = netWorth.assetLines
    .filter(line => !crypto.has(line.id))
    .filter(line => line.riskLevel === RiskLevel.MEDIUM || line.riskLevel === RiskLevel.HIGH)
    .reduce((sum, line) => sum + (line.amount ?? 0), 0);
  return roundToDecimals((risky / total) * 100, 2);
}
