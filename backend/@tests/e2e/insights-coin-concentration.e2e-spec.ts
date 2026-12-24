import { randomUUID } from 'node:crypto';
import { BalanceAccount, BalanceAccountKind, RiskLevel } from '../../src/entities/balance-account.entity';
import { Insight } from '../../src/entities/insight.entity';
import { CryptoWallet, CryptoWalletKind } from '../../src/entities/crypto-wallet.entity';
import { Wallet } from '../../src/entities/wallet.entity';
import { InsightList, InsightsRefreshed } from '../../src/contracts';
import { CryptoBalanceService } from '../../src/modules/crypto/crypto-balance.service';
import { CryptoPriceService } from '../../src/modules/crypto/crypto-price.service';
import { markSentToTelegram, unsentUrgentInsights } from '../../src/modules/telegram/urgent-insights';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail } from './helpers/e2e-app';

const COIN = 'pattern.coin_concentration';
const RISKY = 'pattern.risky_allocation';
/** Today's BTC price in USD, the workspace currency, so no exchange rate is involved. */
const BTC_PRICE = 100_000;

/**
 * One coin holding half of everything owned, on a real database: BTC held in a
 * manual holding and in an exchange account is one coin, the card takes the
 * place of a risky-allocation card the coins alone make fire, and closing it
 * keeps that card away for the snooze.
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

  let quotes: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
    await ctx.call('patch', `/workspaces/${ctx.owner.workspaceId}`, { currency: 'USD' }).expect(200);
    // No price source is reachable from a test: today's price is set here.
    quotes = vi.spyOn(ctx.app.get(CryptoPriceService), 'getCurrentUsdQuotes').mockImplementation(async () => ({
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

  it('keeps the risky card away while the close is snoozed, also at 49%', async () => {
    await setCash(10_410);
    await refresh();
    expect(await cards()).toEqual([]);
  });

  it('keeps it away when the coin loses its price, too', async () => {
    await setCash(10_000);
    quotes.mockImplementation(async () => ({}));
    await refresh();
    expect(await cards()).toEqual([]);
  });

  it('lets the risky card back once the snooze is over', async () => {
    await ctx.dataSource
      .getRepository(Insight)
      .update(
        { userId: ctx.owner.userId, messageKey: COIN, isDismissed: true },
        { dismissedAt: new Date(Date.now() - 8 * 86_400_000) },
      );
    await refresh();
    expect((await cards()).map(card => card.messageKey)).toEqual([RISKY]);
  });
});

/**
 * The Reviewer's case: the coins carry no risk label, another asset is high
 * risk. The risky card is about that asset, so it stays beside the coin card.
 */
describe('Coin concentration beside a risky card about other assets (e2e)', () => {
  const email = `coin-and-risky-${randomUUID()}@example.com`;
  const BTC = 10_000;
  const FUND = 6_000;
  let ctx: ContractApp;
  let bank: Wallet;

  const refresh = () => ctx.answer(InsightsRefreshed, ctx.call('post', '/insights/refresh?locale=en'));
  const cards = async () =>
    (await ctx.answer(InsightList, ctx.call('get', '/insights?limit=50&locale=en'))).items.filter(card =>
      [COIN, RISKY].includes(card.messageKey ?? ''),
    );
  const setCash = (amount: number) =>
    ctx.dataSource.getRepository(Wallet).update({ id: bank.id }, { initialBalance: amount } as Partial<Wallet>);
  type Node = { id: string; code: string; isEditable: boolean; children: Node[] };
  const flatten = (nodes: Node[]): Node[] => nodes.flatMap(node => [node, ...flatten(node.children)]);

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
    await ctx.call('patch', `/workspaces/${ctx.owner.workspaceId}`, { currency: 'USD' }).expect(200);
    vi.spyOn(ctx.app.get(CryptoPriceService), 'getCurrentUsdQuotes').mockImplementation(async () => ({
      BTC: { price: BTC_PRICE, asOf: null },
    }));
    await ctx.call('post', '/crypto/holdings', { asset: 'BTC', amount: String(BTC / BTC_PRICE), costPerUnit: 90_000 }).expect(201);
    await ctx.app.get(CryptoBalanceService).writePortfolioSnapshot(ctx.owner.workspaceId, ctx.owner.userId);

    // A fund worth 6 000 that the person calls high risk; the crypto line keeps no label.
    const tree = (await ctx.call('get', '/reports/balance/accounts').expect(200)).body;
    const fund = flatten(tree.assets).find(node => node.code === 'ASSET_FIXED' && node.isEditable) as Node;
    await ctx
      .call('put', '/reports/balance/snapshot', {
        accountId: fund.id,
        amount: FUND,
        currency: 'USD',
        date: new Date().toISOString().slice(0, 10),
      })
      .expect(200);
    await ctx.dataSource.getRepository(BalanceAccount).update({ id: fund.id }, { riskLevel: RiskLevel.HIGH });

    bank = await ctx.dataSource.getRepository(Wallet).save({
      workspaceId: ctx.owner.workspaceId,
      userId: ctx.owner.userId,
      name: 'Everyday account',
      type: 'checking',
      currency: 'USD',
      initialBalance: 5_000,
      isActive: true,
    } as unknown as Wallet);
  });

  afterAll(async () => {
    await deleteUserByEmail(ctx.dataSource, email);
    await ctx.app.close();
  });

  it('shows both cards, and leaves the risky card that was already open', async () => {
    await refresh();
    const [before] = await cards();
    expect(before.messageKey).toBe(RISKY);

    await setCash(1_000);
    await refresh();

    const shown = await cards();
    expect(shown.map(card => card.messageKey).sort()).toEqual([COIN, RISKY].sort());
    expect(shown.find(card => card.messageKey === RISKY)?.id).toBe(before.id);
    expect(shown.find(card => card.messageKey === COIN)?.title).toBe('BTC is 58% of everything you own');
  });

  // Known and left as it is: a retired card leaves nothing behind, so the same fact
  // returning after a dip is a new row, and Telegram sends it again. Every card
  // works this way; stopping it needs memory of a retired card (see PR #1906).
  it('sends the coin card to Telegram again after a dip to 49%', async () => {
    const telegram = () =>
      unsentUrgentInsights(ctx.dataSource.getRepository(Insight), ctx.owner.userId, ctx.owner.workspaceId);
    const first = (await telegram()).filter(card => card.messageKey === COIN);
    expect(first).toHaveLength(1);
    await markSentToTelegram(ctx.dataSource.getRepository(Insight), first);
    expect((await telegram()).filter(card => card.messageKey === COIN)).toEqual([]);

    // 10 000 of 20 408 is 49%, of 20 000 is 50%.
    await setCash(20_408 - BTC - FUND);
    await refresh();
    expect((await cards()).map(card => card.messageKey)).toEqual([RISKY]);

    await setCash(20_000 - BTC - FUND);
    const back = await refresh();
    expect(back.newInsights.map(item => item.type)).toContain(COIN);
    expect((await telegram()).map(card => card.messageKey)).toContain(COIN);
  });
});
