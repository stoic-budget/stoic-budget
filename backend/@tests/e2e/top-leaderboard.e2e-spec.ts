vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * The Top tables answer for the caller's workspace and the caller's eyes: another member's private
 * row counts in the money under the placeholder, another workspace's rows never appear.
 */
describe('Top leaderboard (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `top-lb-owner-${stamp}@example.com`,
    partner: `top-lb-partner-${stamp}@example.com`,
    other: `top-lb-other-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let other: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test, workspaceId = account.workspaceId) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);
  const day = '2026-03-10';
  const table = (account: E2eAccount, workspaceId = account.workspaceId) =>
    as(
      account,
      request(server()).get(
        '/reports/top-leaderboard?groupBy=payee&type=expense&dateFrom=2026-03-01&dateTo=2026-03-31',
      ),
      workspaceId,
    );

  async function book(account: E2eAccount, merchant: string, amount: number): Promise<string> {
    const category = await as(account, request(server()).post('/categories'))
      .send({ name: `Fun ${stamp} ${merchant}`, type: 'expense' })
      .expect(201);
    const statement = await as(account, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', category.body.id)
      .field('date', day)
      .expect(201);
    const listed = await as(
      account,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    await dataSource.query('UPDATE transactions SET is_verified = true WHERE id = $1', [
      listed.body.data[0].id,
    ]);
    return listed.body.data[0].id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    partner = await registerAccount(app, emails.partner, 'Member Two');
    other = await registerAccount(app, emails.other, 'Member Three');
    await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'USD' })
      .expect(200);
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'member', permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    const [{ id: partnerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, partner.userId],
    );
    await book(owner, 'ACME Store', 10);
    await book(owner, 'Example Bakery', 20);
    const secret = await book(owner, 'Example Jeweller', 50);
    await dataSource.query(
      'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE id = $1',
      [secret, partnerMemberId],
    );
    await as(other, request(server()).patch(`/workspaces/${other.workspaceId}`))
      .send({ currency: 'USD' })
      .expect(200);
    await book(other, 'Other Workspace Shop', 999);
  });

  afterAll(async () => {
    for (const account of [owner, partner, other]) {
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        account.workspaceId,
      ]);
    }
    for (const email of Object.values(emails)) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('counts another member’s private row in the money and names it by the placeholder', async () => {
    const seen = (await table(owner).expect(200)).body;
    expect(seen.totals.total).toBe(80);
    expect(JSON.stringify(seen)).not.toContain('Jeweller');
    expect(seen.rows.map((row: any) => [row.label, row.total])).toEqual([
      ['—', 50],
      ['Example Bakery', 20],
      ['ACME Store', 10],
    ]);
  });

  it('shows the private row to the member who owns it', async () => {
    const seen = (await table(partner, owner.workspaceId).expect(200)).body;
    expect(seen.totals.total).toBe(80);
    expect(seen.rows.map((row: any) => row.label)).toContain('Example Jeweller');
  });

  it('keeps the placeholder in the drill-down of its row too', async () => {
    const rows = (await table(owner).expect(200)).body.rows;
    const secret = rows.find((row: any) => row.label === '—');
    const drill = await as(
      owner,
      request(server()).get(
        `/reports/top-leaderboard?groupBy=payee&type=expense&dateFrom=2026-03-01&dateTo=2026-03-31&rowId=${encodeURIComponent(secret.id)}`,
      ),
    ).expect(200);
    expect(drill.body.records).toHaveLength(1);
    expect(drill.body.records[0]).toMatchObject({ amount: 50, currency: 'USD', date: day });
  });

  it('never carries another workspace’s rows, and refuses a stranger to this workspace', async () => {
    const seen = (await table(owner).expect(200)).body;
    expect(JSON.stringify(seen)).not.toContain('Other Workspace Shop');
    const theirs = (await table(other).expect(200)).body;
    expect(theirs.totals.total).toBe(999);
    expect(theirs.rows).toHaveLength(1);
    const refused = await table(other, owner.workspaceId);
    expect([403, 404]).toContain(refused.status);
    await request(server())
      .get('/reports/top-leaderboard?groupBy=payee&type=expense&dateFrom=2026-03-01&dateTo=2026-03-31')
      .expect(401);
  });

  it('rejects a query it does not know', async () => {
    await as(
      owner,
      request(server()).get(
        '/reports/top-leaderboard?groupBy=nope&type=expense&dateFrom=2026-03-01&dateTo=2026-03-31',
      ),
    ).expect(400);
    await as(
      owner,
      request(server()).get('/reports/top-leaderboard?groupBy=payee&type=expense'),
    ).expect(400);
  });

  it('counts the part of the total a receipt documents, and not a receipt in the trash', async () => {
    const rowOf = async (merchant: string): Promise<string> =>
      (
        await dataSource.query(
          'SELECT id FROM transactions WHERE workspace_id = $1 AND counterparty_name = $2',
          [owner.workspaceId, merchant],
        )
      )[0].id;
    const attach = (transactionId: string, trashed: boolean) =>
      dataSource.query(
        `INSERT INTO receipts (user_id, workspace_id, source, subject, sender, received_at, parsed_data, transaction_id, deleted_at)
         VALUES ($1, $2, 'scan', 'probe.jpg', 'scan', now(), '{}'::jsonb, $3, ${trashed ? 'now()' : 'NULL'})`,
        [owner.userId, owner.workspaceId, transactionId],
      );
    const receiptTotal = async (): Promise<number> =>
      (await table(owner).expect(200)).body.totals.receiptTotal;

    expect(await receiptTotal()).toBe(0);
    await attach(await rowOf('Example Bakery'), true);
    expect(await receiptTotal()).toBe(0);
    await attach(await rowOf('ACME Store'), false);
    await attach(await rowOf('ACME Store'), false);

    // 10 once, however many receipts; the bakery's only receipt is in the trash.
    expect(await receiptTotal()).toBe(10);
    const body = (await table(owner).expect(200)).body;
    expect(body.totals.total).toBe(80);
    expect(body.comparison.receiptTotal).toMatchObject({ delta: 10, trend: 'up' });
  });
});
