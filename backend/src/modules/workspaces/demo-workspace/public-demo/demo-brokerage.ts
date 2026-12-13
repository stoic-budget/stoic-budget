import type { DataSource } from 'typeorm';
import { roundToScale } from '../../../../common/utils/money.util';
import { BalanceSnapshot } from '../../../../entities/balance-snapshot.entity';
import {
  WorkspaceSecurityPrice,
  WorkspaceSecurityPriceSource,
} from '../../../../entities/workspace-security-price.entity';
import type { InvestmentTradesService } from '../../../investments/investment-trades.service';
import type { InvestmentsService } from '../../../investments/investments.service';
import { addDays } from '../demo-dates';

export interface DemoBrokerageDeps {
  dataSource: DataSource;
  investments: InvestmentsService;
  trades: InvestmentTradesService;
}

/** A fund no price feed knows, spelled as a holding stores a ticker, market suffix included. */
const SYMBOL = 'DEMOWORLD.US';
const HISTORY_DAYS = 420;
const BUY_DAYS = [350, 290, 230, 170, 110, 50];
const UNITS_PER_BUY = 12;

/** A close covers its week: what the fund cost `daysAgo` days back is the latest one by then. */
function quotedAt(daysAgo: number): number {
  return Number(closeAt(Math.ceil(daysAgo / 7) * 7));
}

/** The fund's price `daysAgo` days back: a steady rise with a dip or two. */
function closeAt(daysAgo: number): string {
  const week = Math.floor((HISTORY_DAYS - daysAgo) / 7);
  return (82 + week * 0.34 + 3 * Math.sin(week / 4)).toFixed(2); // not money: demo seed text
}

/**
 * A brokerage account with six buys over the year and weekly closes of its one
 * fund, so the returns page has a value, money put in and a curve to show.
 */
export async function seedDemoBrokerage(
  deps: DemoBrokerageDeps,
  ids: { workspaceId: string; userId: string },
  anchor: string,
): Promise<void> {
  // Weekly from the oldest day to the anchor itself, which the holding's price matches.
  const daysAgo = Array.from({ length: HISTORY_DAYS / 7 + 1 }, (_, week) => week * 7);
  await deps.dataSource.getRepository(WorkspaceSecurityPrice).insert(
    daysAgo.map(days => ({
      workspaceId: ids.workspaceId,
      symbol: SYMBOL,
      priceDate: addDays(anchor, -days),
      close: closeAt(days),
      currency: 'EUR',
      source: WorkspaceSecurityPriceSource.MANUAL,
    })),
  );
  const account = await deps.investments.createAccount(ids.userId, ids.workspaceId, {
    name: 'Brokerage',
    kind: 'investment',
  });
  const holding = await deps.investments.addHolding(ids.userId, ids.workspaceId, account.id, {
    name: 'World Index Fund',
    symbol: SYMBOL,
    assetClass: 'etf',
    price: Number(closeAt(0)),
    priceCurrency: 'EUR',
  });
  for (const days of BUY_DAYS) {
    await deps.trades.create(ids.userId, ids.workspaceId, null, holding.id, {
      kind: 'buy',
      date: addDays(anchor, -days),
      quantity: UNITS_PER_BUY,
      price: quotedAt(days),
      fee: 1,
      currency: 'EUR',
    });
  }
  await seedBalanceHistory(deps.dataSource, ids.workspaceId, account.id, anchor);
}

/**
 * What the account was worth each week and on each buy day. The trades wrote
 * today's balance only, and net worth would jump by the whole account today.
 */
async function seedBalanceHistory(
  dataSource: DataSource,
  workspaceId: string,
  accountId: string,
  anchor: string,
): Promise<void> {
  const weeks = Array.from({ length: Math.floor(BUY_DAYS[0] / 7) }, (_, week) => (week + 1) * 7);
  await dataSource.getRepository(BalanceSnapshot).upsert(
    [...new Set([...BUY_DAYS, ...weeks])].map(days => ({
      workspaceId,
      accountId,
      snapshotDate: addDays(anchor, -days),
      amount: roundToScale(
        BUY_DAYS.filter(bought => bought >= days).length * UNITS_PER_BUY * quotedAt(days),
      ),
      currency: 'EUR',
    })),
    ['workspaceId', 'accountId', 'snapshotDate'],
  );
}
