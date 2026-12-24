import { randomUUID } from 'node:crypto';
import { BalanceAccount, BalanceAccountKind, RiskLevel } from '../../src/entities/balance-account.entity';
import { CryptoWallet, CryptoWalletKind } from '../../src/entities/crypto-wallet.entity';
import { Insight } from '../../src/entities/insight.entity';
import { Wallet } from '../../src/entities/wallet.entity';
import { InsightList, InsightsRefreshed } from '../../src/contracts';
import { CryptoBalanceService } from '../../src/modules/crypto/crypto-balance.service';
import { CryptoPriceService } from '../../src/modules/crypto/crypto-price.service';
import { NetWorthService } from '../../src/modules/net-worth/net-worth.service';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail } from './helpers/e2e-app';

const COIN = 'pattern.coin_concentration';
const RISKY = 'pattern.risky_allocation';

describe('zz-probe coin concentration (e2e)', () => {
  const email = `zz-probe-coin-${randomUUID()}@example.com`;
  let ctx: ContractApp;
  let bank: Wallet;
  let exchange: CryptoWallet;

  const refresh = () => ctx.answer(InsightsRefreshed, ctx.call('post', '/insights/refresh?locale=en'));
  const cards = async () =>
    (await ctx.answer(InsightList, ctx.call('get', '/insights?limit=50&locale=en'))).items.filter(card =>
      [COIN, RISKY].includes(card.messageKey ?? ''),
    );
  const setCash = (amount: number) =>
    ctx.dataSource.getRepository(Wallet).update({ id: bank.id }, { initialBalance: amount } as Partial<Wallet>);
  const log = async (label: string, refreshed: { newInsights: Array<{ type: string }> }) => {
    const shown = await cards();
    const nw = await ctx.app.get(NetWorthService).getNetWorth(ctx.owner.workspaceId, { range: '30d' });
    console.log(
      `PROBE ${label}: shown=${JSON.stringify(shown.map(c => [c.messageKey, c.title]))} new=${JSON.stringify(
        refreshed.newInsights.map(i => i.type),
      )} assetsTotal=${nw.assetsTotal} crypto=${JSON.stringify(nw.byAssetClass)}`,
    );
    return shown;
  };

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
    await ctx.call('patch', `/workspaces/${ctx.owner.workspaceId}`, { currency: 'USD' }).expect(200);
    vi.spyOn(ctx.app.get(CryptoPriceService), 'getCurrentUsdQuotes').mockImplementation(async () => ({
      BTC: { price: 100_000, asOf: null },
    }));
    await ctx.call('post', '/crypto/holdings', { asset: 'BTC', amount: '0.05', costPerUnit: 90_000 }).expect(201);
    exchange = await ctx.dataSource.getRepository(CryptoWallet).save({
      workspaceId: ctx.owner.workspaceId,
      kind: CryptoWalletKind.EXCHANGE,
      chainId: 0,
      label: 'ACME Exchange',
      balances: [{ asset: 'BTC', amount: '0.05' }],
    } as Partial<CryptoWallet>);
    await ctx.app.get(CryptoBalanceService).writePortfolioSnapshot(ctx.owner.workspaceId, ctx.owner.userId);
    await ctx.dataSource
      .getRepository(BalanceAccount)
      .update({ workspaceId: ctx.owner.workspaceId, accountKind: BalanceAccountKind.CRYPTO }, { riskLevel: RiskLevel.HIGH });
    bank = await ctx.dataSource.getRepository(Wallet).save({
      workspaceId: ctx.owner.workspaceId,
      userId: ctx.owner.userId,
      name: 'Everyday account',
      type: 'checking',
      currency: 'USD',
      initialBalance: 10_000,
      isActive: true,
    } as unknown as Wallet);
  });

  afterAll(async () => {
    await deleteUserByEmail(ctx.dataSource, email);
    await ctx.app.close();
  });

  it('dismiss at 50%, then share dips to 49%', async () => {
    const r1 = await refresh();
    const [card] = await log('at 50%', r1);
    await ctx.call('post', `/insights/${card.id}/dismiss`).expect(200);
    await setCash(10_410);
    const r2 = await refresh();
    await log('after dismiss, 49%', r2);
    await setCash(10_000);
    const r3 = await refresh();
    await log('back at 50%', r3);
  });

  it('dismissed, then an unpriced coin appears in the exchange (fact unchanged)', async () => {
    await ctx.dataSource.getRepository(CryptoWallet).update(
      { id: exchange.id },
      { balances: [{ asset: 'BTC', amount: '0.05' }, { asset: 'ACME', amount: '5' }] } as any,
    );
    const r = await refresh();
    await log('dismissed + unpriced ACME', r);
    await ctx.dataSource.getRepository(CryptoWallet).update(
      { id: exchange.id },
      { balances: [{ asset: 'BTC', amount: '0.05' }] } as any,
    );
  });

  it('overdrawn account: crypto line larger than all assets', async () => {
    await ctx.dataSource.getRepository(Insight).delete({ userId: ctx.owner.userId });
    await setCash(-5_000);
    const r = await refresh();
    await log('cash -5000', r);
  });
});
