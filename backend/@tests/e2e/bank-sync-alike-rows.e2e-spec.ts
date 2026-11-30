vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BANK_SYNC_FETCH } from '../../src/modules/bank-sync/bank-sync-provider.interface';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

const now = Math.floor(Date.now() / 1000);
const yesterday = now - 24 * 60 * 60;

/** Two fares of one day, alike in all but the bank's id. */
const fare = (id: string) => ({
  id,
  posted: yesterday,
  amount: '-2.90',
  description: 'EXAMPLE TRANSIT',
  payee: 'Example Transit - Fare',
});

const bridge = {
  claimUrl: 'https://bridge-f.example.org/simplefin/claim/demo',
  accessUrl: 'https://demo:secret-f@bridge-f.example.org/simplefin',
};
interface FeedRow {
  id: string;
  posted: number;
  transacted_at?: number;
  amount: string;
  description: string;
  payee: string;
  pending?: boolean;
}
/** SimpleFIN sends a hold with `posted: 0` and its day in `transacted_at`. */
const hold = (id: string): FeedRow => ({ ...fare(id), posted: 0, transacted_at: yesterday, pending: true });

/** What each account's feed lists: ACT-F has no wallet, ACT-W has one. */
const feeds: Record<string, FeedRow[]> = { 'ACT-F': [fare('F-1')], 'ACT-W': [] };

/** A stand-in for SimpleFIN Bridge that serves whatever `feeds` hold. Nothing leaves the process. */
async function standIn(url: string, init: RequestInit = {}): Promise<Response> {
  if (url === bridge.claimUrl && init.method === 'POST') {
    return new Response(bridge.accessUrl, { status: 200 });
  }
  if (url.startsWith(new URL(bridge.accessUrl).origin)) {
    const balancesOnly = new URL(url).searchParams.get('balances-only') === '1';
    return new Response(
      JSON.stringify({
        errors: [],
        accounts: Object.entries(feeds).map(([id, transactions]) => ({
          org: { name: 'Demo Bank', domain: 'demo.example' },
          id,
          name: id === 'ACT-F' ? 'Travel card' : 'Checking',
          currency: 'USD',
          balance: '100.00',
          'balance-date': now,
          transactions: balancesOnly ? [] : transactions,
        })),
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }
  return new Response('', { status: 401 });
}

/**
 * Alike rows of an account linked to no wallet: two fares the bank sent under
 * their own ids both count, and a fare the bank renumbers is not counted again.
 * The same holds for an account with a wallet.
 */
describe('Bank sync alike rows (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `bank-alike-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let connectionId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  const awaitParsed = async (statementId: string) => {
    for (let attempt = 0; attempt < 180; attempt += 1) {
      const res = await as(request(server()).get(`/statements/${statementId}`)).expect(200);
      if (res.body.status === 'completed') return;
      if (res.body.status === 'failed') throw new Error(`statement ${statementId} failed to parse`);
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error(`statement ${statementId} never finished parsing`);
  };
  const pull = async () => {
    // A manual pull is refused within a minute of the last one: pretend that minute passed.
    await dataSource.query(
      `UPDATE open_protocol_settings SET last_pull_attempt_at = now() - interval '5 minutes'
       WHERE integration_id = $1`,
      [connectionId],
    );
    // Pulls of one-fare feeds make files of one name and size: an upload within
    // five minutes of such a file is refused as a repeat. Pretend those passed too.
    await dataSource.query(
      `UPDATE statements SET created_at = created_at - interval '10 minutes' WHERE workspace_id = $1`,
      [owner.workspaceId],
    );
    const res = await as(
      request(server()).post(`/integrations/bank-sync/connections/${connectionId}/sync`),
    ).expect(201);
    for (const account of res.body.accounts as Array<{ statementId: string | null }>) {
      if (account.statementId) await awaitParsed(account.statementId);
    }
    return res.body;
  };
  /** What the workspace spends from one account's rows (`<account>:<id>`): counted rows only. */
  const spent = async (account = 'ACT-F') =>
    Number(
      (
        await dataSource.query(
          `SELECT COALESCE(SUM(debit), 0) AS total FROM transactions
            WHERE workspace_id = $1 AND is_duplicate = false AND is_pending = false
              AND document_number LIKE $2`,
          [owner.workspaceId, `${account}:%`],
        )
      )[0].total,
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] })
      .overrideProvider(BANK_SYNC_FETCH)
      .useValue(standIn)
      .compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'USD' })
      .expect(200);

    const connection = await as(request(server()).post('/integrations/bank-sync/connections/token'))
      .send({
        provider: 'simplefin',
        setupToken: Buffer.from(bridge.claimUrl).toString('base64'),
        label: 'Bridge',
      })
      .expect(201);
    connectionId = connection.body.id;
    // No wallet: the account is pulled on its own.
    await as(
      request(server()).patch(`/integrations/bank-sync/connections/${connectionId}/accounts/ACT-F`),
    )
      .send({ enabled: true })
      .expect(200);
    const wallet = await as(request(server()).post('/wallets'))
      .send({ name: 'Checking', currency: 'USD' })
      .expect(201);
    await as(
      request(server()).patch(`/integrations/bank-sync/connections/${connectionId}/accounts/ACT-W`),
    )
      .send({ enabled: true, walletId: wallet.body.id })
      .expect(200);
  }, 180_000);

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app?.close();
  }, 60_000);

  it('counts a second alike fare under its own id, and a renumbered fare once', async () => {
    await pull();
    expect(await spent()).toBeCloseTo(2.9);

    feeds['ACT-F'] = [fare('F-1'), fare('F-2')];
    await pull();
    expect(await spent()).toBeCloseTo(5.8);

    // The bank renumbers the first fare: the same payment, not a third one.
    feeds['ACT-F'] = [fare('F-1R'), fare('F-2')];
    await pull();
    expect(await spent()).toBeCloseTo(5.8);
  }, 240_000);

  it('counts a new fare beside an alike hold the same pull books, with and without a wallet', async () => {
    feeds['ACT-F'] = [hold('H-1')];
    feeds['ACT-W'] = [hold('W-1')];
    await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [owner.workspaceId]);
    await pull();
    expect(await spent('ACT-F')).toBe(0);
    expect(await spent('ACT-W')).toBe(0);

    // The hold books under its own id, and a second alike fare comes with it.
    feeds['ACT-F'] = [fare('H-1'), fare('H-2')];
    feeds['ACT-W'] = [fare('W-1'), fare('W-2')];
    await pull();
    expect(await spent('ACT-F')).toBeCloseTo(5.8);
    expect(await spent('ACT-W')).toBeCloseTo(5.8);
  }, 240_000);
});
