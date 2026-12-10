vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, type Repository } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { CryptoWallet } from '../../src/entities/crypto-wallet.entity';
import { Workspace, WorkspaceKind } from '../../src/entities/workspace.entity';
import { writeAwaiting } from '../../src/modules/crypto/crypto-awaiting-rate';
import { CryptoAwaitingRateListener } from '../../src/modules/crypto/crypto-awaiting-rate.listener';
import { CryptoImportService } from '../../src/modules/crypto/crypto-import.service';
import { CryptoSyncService } from '../../src/modules/crypto/crypto-sync.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

const HEADER =
  'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes';
const DAY = '2026-02-10';
/**
 * An ETH reward priced in `currency`, which has no rate until a test gives it one. Each test has
 * its own currency: a rate found once stays cached.
 */
const reward = (id: string, amount: number, currency: string) =>
  `${id},${DAY}T10:00:00Z,Rewards Income,ETH,${amount},${currency},2000,1000.00,1000.00,0.00,Reward`;
/** A coin on no price list, with no money stated: held, never booked. */
const unpriced = `u-1,${DAY}T10:00:00Z,Receive,ZZQ,7,,,,,,Received`;

/** What waits for a rate is booked without losing anything else the account holds. */
describe('Booking what waited for a rate (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let wallets: Repository<CryptoWallet>;
  let owner: E2eAccount;
  const emails: string[] = [];

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    wallets = dataSource.getRepository(CryptoWallet);
  });

  beforeEach(async () => {
    const email = `crypto-retry-${Date.now()}-${emails.length}@example.com`;
    emails.push(email);
    owner = await registerAccount(app, email, 'Member One');
    await call('patch', `/workspaces/${owner.workspaceId}`).send({ currency: 'ISK' }).expect(200);
  });

  afterEach(async () => {
    await dataSource.query(`DELETE FROM exchange_rates WHERE source = 'retry-spec'`);
  });

  afterAll(async () => {
    for (const email of emails) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  const call = (method: 'get' | 'post' | 'patch', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId);
  const importRows = (...rows: string[]) =>
    call('post', '/crypto/import')
      .attach('file', Buffer.from([HEADER, ...rows].join('\n')), {
        filename: 'export.csv',
        contentType: 'text/csv',
      })
      .expect(201);
  /** A rate as a provider's feed stores it: nothing announces it. */
  const providerRate = (base: string) =>
    dataSource.query(
      `INSERT INTO exchange_rates (base_currency, target_currency, rate, rate_date, source)
       VALUES ($1, 'ISK', 13, $2, 'retry-spec')`,
      [base, DAY],
    );
  const wallet = () => wallets.findOneByOrFail({ workspaceId: owner.workspaceId });
  const held = async (asset: string) =>
    (await wallet()).balances.find(balance => balance.asset === asset)?.amount;
  const waitingFor = async () =>
    ((await wallet()).awaitingRate ?? []).map(row => row.currency).sort();

  it('books a waiting row by hourly sweep and keeps the unpriced coin of the same file', async () => {
    await importRows(unpriced, reward('r-1', 0.5, 'AMD'));
    expect(await held('ZZQ')).toBe('7');
    expect(await held('ETH')).toBe('0.5');

    // Waiting indeed, so the sweep below is what books it.
    expect(await waitingFor()).toEqual(['AMD']);

    await providerRate('AMD');
    await app.get(CryptoAwaitingRateListener).sweep();

    expect(await waitingFor()).toEqual([]);
    expect(await held('ZZQ')).toBe('7');
    expect(await held('ETH')).toBe('0.5');
  });

  it('leaves what a past version waits with to the version', async () => {
    await importRows(reward('r-1', 0.5, 'RON'));
    await providerRate('RON');
    const kind = (value: WorkspaceKind) =>
      dataSource.getRepository(Workspace).update(owner.workspaceId, { kind: value });

    await kind(WorkspaceKind.VERSION);
    await app.get(CryptoAwaitingRateListener).sweep();
    expect(await waitingFor()).toEqual(['RON']);

    // The same wallet in a workspace in use is booked: the filter was what kept it.
    await kind(WorkspaceKind.STANDARD);
    await app.get(CryptoAwaitingRateListener).sweep();
    expect(await waitingFor()).toEqual([]);
  });

  it('keeps every entry when two writes overlap', async () => {
    await importRows(reward('r-1', 0.5, 'BGN'));
    const stored = await wallet();
    const row = (currency: string) => ({
      ref: `${currency}|ETH|value|income`,
      asset: 'ETH',
      currency,
      day: DAY,
      side: 'income' as const,
    });
    let release = () => {};
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    let reading = () => {};
    const firstRead = new Promise<void>(resolve => {
      reading = resolve;
    });

    // The first write has read the wallet and has not written it yet.
    const first = writeAwaiting(wallets, stored, [row('DKK')], async () => {
      reading();
      await held;
      return {};
    });
    await firstRead;
    // With the row locked the second one waits for it; without, it writes from the same reading.
    const second = writeAwaiting(wallets, stored, [row('SEK')]);
    await new Promise(resolve => setTimeout(resolve, 300));
    release();
    await Promise.all([first, second]);

    expect(await waitingFor()).toEqual(['BGN', 'DKK', 'SEK']);
  });

  it('counts what an earlier file still waits with when a later one is imported', async () => {
    await importRows(reward('r-1', 0.5, 'PLN'));
    await importRows(reward('r-2', 0.3, 'SEK'));

    expect(await waitingFor()).toEqual(['PLN', 'SEK']);
    expect(await held('ETH')).toBe('0.8');
  });

  it('keeps an entry a later import added while an older wallet was being retried', async () => {
    await importRows(reward('r-1', 0.5, 'CZK'));
    const stale = await wallet();
    await importRows(reward('r-2', 0.3, 'SEK'));
    await providerRate('CZK');

    await app.get(CryptoImportService).retryAwaiting(stale);

    expect(await waitingFor()).toEqual(['SEK']);
    expect(await held('ETH')).toBe('0.8');
  });

  it('keeps an entry added between an import reading the wallet and writing it', async () => {
    await importRows(reward('r-1', 0.5, 'HUF'));
    const service = app.get(CryptoImportService);
    const persist = service['persist'].bind(service);
    const meanwhile = {
      ref: 'other|ETH|value|income',
      asset: 'ETH',
      currency: 'DKK',
      day: DAY,
      side: 'income' as const,
    };
    const spy = vi.spyOn(service as never, 'persist' as never).mockImplementationOnce((async (
      ...args: Parameters<typeof persist>
    ) => {
      const current = await wallet();
      await wallets.update(current.id, {
        awaitingRate: [...(current.awaitingRate ?? []), meanwhile],
      });
      return persist(...args);
    }) as never);

    await importRows(reward('r-2', 0.3, 'SEK'));
    spy.mockRestore();

    expect(await waitingFor()).toEqual(['DKK', 'HUF', 'SEK']);
  });

  it('keeps an entry added while a chain wallet was being synced', async () => {
    const stale = await wallets.save(
      wallets.create({
        workspaceId: owner.workspaceId,
        address: `0x${'1'.repeat(40)}`,
        chainId: 1,
        balances: [],
      }),
    );
    await wallets.update(stale.id, {
      awaitingRate: [
        { ref: 'h|ETH|value|income', asset: 'ETH', currency: 'USD', day: DAY, side: 'income' },
      ],
    });
    const sync = app.get(CryptoSyncService);
    const spy = vi
      .spyOn(sync as never, 'readChain' as never)
      .mockResolvedValue({ balances: [], transfers: [] } as never);

    await sync.syncWallet(stale);
    spy.mockRestore();

    expect(await waitingFor()).toEqual(['USD']);
  });
});
