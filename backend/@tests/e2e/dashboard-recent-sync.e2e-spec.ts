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

/** A stand-in for SimpleFIN Bridge, as in bank-sync.e2e-spec: nothing leaves the process. */
const bridge = {
  claimUrl: 'https://bridge.example.org/simplefin/claim/demo',
  accessUrl: 'https://demo:secret@bridge.example.org/simplefin',
  // Digits in the provider's own account id: not a number of the person's to show.
  accountId: 'ACT-4821',
};
const PAYEE = 'ACME Synced Cafe';

async function standIn(url: string, init: RequestInit = {}): Promise<Response> {
  if (url === bridge.claimUrl && init.method === 'POST') {
    return new Response(bridge.accessUrl, { status: 200 });
  }
  if (url.startsWith(new URL(bridge.accessUrl).origin)) {
    const now = Math.floor(Date.now() / 1000);
    const balancesOnly = new URL(url).searchParams.get('balances-only') === '1';
    return new Response(
      JSON.stringify({
        errors: [],
        accounts: [
          {
            org: { name: 'Demo Bank', domain: 'demo.example' },
            id: bridge.accountId,
            name: 'Checking',
            currency: 'USD',
            balance: '100.00',
            'balance-date': now,
            transactions: balancesOnly
              ? []
              : [{ id: 'S-1', posted: now, amount: '-8.00', description: PAYEE, payee: PAYEE }],
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }
  return new Response('', { status: 401 });
}

/** A row a bank feed brought in, with no account picked, names the feed on the dashboard. */
describe('Dashboard recent transactions from a bank feed (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  const email = `dashboard-recent-sync-${Date.now()}@example.com`;
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  const recentSources = async () => {
    const res = await as(request(server()).get('/dashboard?range=month')).expect(200);
    const rows = res.body.recentTransactions as Array<{
      description: string;
      account: string | null;
      origin: string;
    }>;
    return rows.map(({ description, account, origin }) => ({ description, account, origin }));
  };

  const awaitParsed = async (statementId: string) => {
    for (let attempt = 0; attempt < 180; attempt += 1) {
      const res = await as(request(server()).get(`/statements/${statementId}`)).expect(200);
      if (res.body.status === 'completed') return;
      if (res.body.status === 'failed') throw new Error(`statement ${statementId} failed to parse`);
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error(`statement ${statementId} never finished parsing`);
  };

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
  }, 180_000);

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('reads "Bank feed", with no digits of the provider\'s account id', async () => {
    const connection = await as(request(server()).post('/integrations/bank-sync/connections/token'))
      .send({
        provider: 'simplefin',
        setupToken: Buffer.from(bridge.claimUrl).toString('base64'),
        label: 'Bridge',
      })
      .expect(201);
    // The account is enabled with no wallet picked: its rows sit in no account.
    const pull = await as(
      request(server()).post(`/integrations/bank-sync/connections/${connection.body.id}/sync`),
    ).expect(201);
    const statementId = pull.body.accounts[0].statementId as string;
    await awaitParsed(statementId);
    // Confirmed, as the person would in Review: the card lists confirmed rows only.
    await dataSource.query('UPDATE transactions SET is_verified = true WHERE statement_id = $1', [
      statementId,
    ]);

    expect(await recentSources()).toEqual([{ description: PAYEE, account: null, origin: 'sync' }]);

    // Read again, keeping the person's edits or not: still the feed's document.
    for (const mode of ['merge', 'replace']) {
      await as(request(server()).post(`/statements/${statementId}/reprocess?mode=${mode}`)).expect(201);
      await awaitParsed(statementId);
      await dataSource.query('UPDATE transactions SET is_verified = true WHERE statement_id = $1', [
        statementId,
      ]);
      expect({ mode, rows: await recentSources() }).toEqual({
        mode,
        rows: [{ description: PAYEE, account: null, origin: 'sync' }],
      });
    }
  }, 240_000);
});
