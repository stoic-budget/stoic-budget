import { randomUUID } from 'node:crypto';
import { BalanceAccount, BalanceAccountKind, RiskLevel } from '../../src/entities/balance-account.entity';
import { CryptoWallet, CryptoWalletKind } from '../../src/entities/crypto-wallet.entity';
import { Wallet } from '../../src/entities/wallet.entity';
import { InsightList, InsightsRefreshed } from '../../src/contracts';
import { CryptoBalanceService } from '../../src/modules/crypto/crypto-balance.service';
import { CryptoPriceService } from '../../src/modules/crypto/crypto-price.service';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail } from './helpers/e2e-app';

const COIN = 'pattern.coin_concentration';
const RISKY = 'pattern.risky_allocation';
/** Today's BTC price in USD, the workspace currency, so no exchange rate is involved. */
const BTC_PRICE = 100_000;

/**
 * One coin holding half of everything owned, on a real database: BTC held in a
 * manual holding and in an exchange account is one coin, the card takes the
 * place of the risky-allocation card, and closing it does not bring that card back.
 */
describe('Coin concentration advice (e2e)', () => {
  const email = `coin-concentration-${randomUUID()}@example.com`;
  let ctx: ContractApp;
  let bank: Wallet;

  const refresh = () => ctx.answer(InsightsRefreshed, ctx.call('post', '/insights/refresh?locale=en'));
  const cards = async () =>
    (await ctx.answer(InsightList, ctx.call('get', '/insights?limit=50&locale=en'))).items.filter(card =>
      [COIN, RISKY].includes(card.messageKey ?? ''),
    );
  const setCash = (amount: number) =>
    ctx.dataSource.getRepository(Wallet).update({ id: bank.id }, { initialBalance: amount } as Partial<Wallet>);

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
    await ctx.call('patch', `/workspaces/${ctx.owner.workspaceId}`, { currency: 'USD' }).expect(200);
    // No price source is reachable from a test: today's price is set here.
    vi.spyOn(ctx.app.get(CryptoPriceService), 'getCurrentUsdQuotes').mockImplementation(async () => ({
      BTC: { price: BTC_PRICE, asOf: null },
    }));

    // 0.05 BTC by hand and 0.05 BTC on an exchange: 10 000 of BTC in all.
    await ctx.call('post', '/crypto/holdings', { asset: 'BTC', amount: '0.05', costPerUnit: 90_000 }).expect(201);
    await ctx.dataSource.getRepository(CryptoWallet).save({
      workspaceId: ctx.owner.workspaceId,
      kind: CryptoWalletKind.EXCHANGE,
      chainId: 0,
      label: 'ACME Exchange',
      balances: [{ asset: 'BTC', amount: '0.05' }],
    } as Partial<CryptoWallet>);
    await ctx.app.get(CryptoBalanceService).writePortfolioSnapshot(ctx.owner.workspaceId, ctx.owner.userId);
    // The person calls their crypto high risk, so the risky-allocation card has a fact to state.
    await ctx.dataSource
      .getRepository(BalanceAccount)
      .update({ workspaceId: ctx.owner.workspaceId, accountKind: BalanceAccountKind.CRYPTO }, { riskLevel: RiskLevel.HIGH });

    bank = await ctx.dataSource.getRepository(Wallet).save({
      workspaceId: ctx.owner.workspaceId,
      userId: ctx.owner.userId,
      name: 'Everyday account',
      type: 'checking',
      currency: 'USD',
      initialBalance: 10_410,
      isActive: true,
    } as unknown as Wallet);
  });

  afterAll(async () => {
    await deleteUserByEmail(ctx.dataSource, email);
    await ctx.app.close();
  });

  it('stays quiet at 49%, leaving the risky-allocation card', async () => {
    await refresh();
    expect((await cards()).map(card => card.messageKey)).toEqual([RISKY]);
  });

  it('names the coin at 50%, summed over both places, in place of the risky card', async () => {
    await setCash(10_000);
    await refresh();

    const shown = await cards();
    expect(shown.map(card => card.messageKey)).toEqual([COIN]);
    expect(shown[0]).toMatchObject({
      type: COIN,
      title: 'BTC is 50% of everything you own',
      messageParams: { coin: 'BTC', percent: 50 },
    });
  });

  it('brings back neither card once the person closes it', async () => {
    const [card] = await cards();
    await ctx.call('post', `/insights/${card.id}/dismiss`).expect(200);

    const again = await refresh();
    expect(again.newInsights.map(item => item.type)).not.toContain(RISKY);
    expect(await cards()).toEqual([]);
  });
});
