vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BackupDataService } from '../../src/modules/backups/backup-data.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A private tag is its author's alone: another member of the same workspace,
 * the owner included, never reads it, its name, or which rows carry it, and
 * never strips it from a row by saving their own tags.
 */
describe('Private tags (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let backups: BackupDataService;
  const stamp = Date.now();
  const emails = {
    author: `tag-priv-author-${stamp}@example.com`,
    partner: `tag-priv-partner-${stamp}@example.com`,
  };
  // The author owns the workspace here, so "even the owner" is the partner's
  // view of the author's tags turned round: the partner is the one asking.
  let author: E2eAccount;
  let partner: E2eAccount;
  let partnerMemberId: string;
  const HABIT = `Example Habit ${stamp}`;
  const SHARED = `Example Shared ${stamp}`;
  const ids: Record<string, string> = {};

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', author.workspaceId);
  const server = () => app.getHttpServer();

  async function book(amount: number, merchant: string): Promise<string> {
    const statement = await as(author, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', ids.category)
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const listed = await as(
      author,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    backups = moduleFixture.get(BackupDataService);

    author = await registerAccount(app, emails.author, 'Member One');
    partner = await registerAccount(app, emails.partner, 'Member Two');
    await as(author, request(server()).patch(`/workspaces/${author.workspaceId}`))
      .send({ currency: 'USD' })
      .expect(200);
    const invite = await as(
      author,
      request(server()).post(`/workspaces/${author.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'admin', permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    [{ id: partnerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [author.workspaceId, partner.userId],
    );

    ids.category = (
      await as(author, request(server()).post('/categories'))
        .send({ name: `Kiosk ${stamp}`, type: 'expense' })
        .expect(201)
    ).body.id;
    ids.habit = (
      await as(author, request(server()).post('/tags'))
        .send({ name: HABIT, isPrivate: true })
        .expect(201)
    ).body.id;
    ids.shared = (
      await as(author, request(server()).post('/tags')).send({ name: SHARED }).expect(201)
    ).body.id;
    ids.row = await book(12, 'Example Kiosk');
    await as(author, request(server()).put(`/transactions/${ids.row}/tags`))
      .send({ tagIds: [ids.habit, ids.shared] })
      .expect(200);
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, emails.partner);
    await deleteUserByEmail(dataSource, emails.author);
    await app.close();
  });

  it('shows the author their private tag, marked, and the partner only the shared one', async () => {
    const mine = (await as(author, request(server()).get('/tags')).expect(200)).body;
    expect(mine.find((tag: { id: string }) => tag.id === ids.habit)).toMatchObject({
      name: HABIT,
      isPrivate: true,
    });

    const theirs = (await as(partner, request(server()).get('/tags')).expect(200)).body;
    expect(theirs.map((tag: { id: string }) => tag.id)).toEqual([ids.shared]);
    const legacy = (await as(partner, request(server()).get('/storage/tags')).expect(200)).body;
    expect(legacy.map((tag: { id: string }) => tag.id)).toEqual([ids.shared]);
  });

  it('answers 404 to the partner for the private tag’s page, rename and delete', async () => {
    await as(partner, request(server()).get(`/tags/${ids.habit}/summary`)).expect(404);
    await as(partner, request(server()).patch(`/tags/${ids.habit}`))
      .send({ name: 'Renamed' })
      .expect(404);
    await as(partner, request(server()).delete(`/tags/${ids.habit}`)).expect(404);
    await as(author, request(server()).get(`/tags/${ids.habit}/summary`)).expect(200);
  });

  it('does not tell the partner which rows carry it', async () => {
    const links = (
      await as(partner, request(server()).get('/tags/transaction-links')).expect(200)
    ).body;
    expect(links.some((link: { tagId: string }) => link.tagId === ids.habit)).toBe(false);
    expect(links).toContainEqual({ transactionId: ids.row, tagId: ids.shared });

    for (const query of [`tagId=${ids.habit}`, `tagIds=${ids.habit}`]) {
      const list = (
        await as(partner, request(server()).get(`/transactions?${query}`)).expect(200)
      ).body;
      expect(list.total).toBe(0);
    }
    const mine = (
      await as(author, request(server()).get(`/transactions?tagId=${ids.habit}`)).expect(200)
    ).body;
    expect(mine.total).toBe(1);

    const rowTags = (
      await as(partner, request(server()).get(`/transactions/${ids.row}/tags`)).expect(200)
    ).body;
    expect(rowTags.map((tag: { id: string }) => tag.id)).toEqual([ids.shared]);

    const report = (
      await as(
        partner,
        request(server()).get('/reports/spend-flow?groupBy=tag&type=expense'),
      ).expect(200)
    ).body;
    expect(report.nodes.some((node: { id: string }) => node.id === `tag:${ids.habit}`)).toBe(
      false,
    );
  });

  it('keeps the author’s tag on the row when the partner replaces the row’s tags', async () => {
    await as(partner, request(server()).put(`/transactions/${ids.row}/tags`))
      .send({ tagIds: [] })
      .expect(200);
    // The partner cannot put it on a row either: it reads as missing.
    await as(partner, request(server()).put(`/transactions/${ids.row}/tags`))
      .send({ tagIds: [ids.habit] })
      .expect(400);

    const left = (
      await as(author, request(server()).get(`/transactions/${ids.row}/tags`)).expect(200)
    ).body;
    expect(left.map((tag: { id: string }) => tag.id)).toEqual([ids.habit]);
  });

  it('never files a folder or a rule under a private tag', async () => {
    const folder = await as(author, request(server()).post('/storage/folders'))
      .send({ name: 'Habit folder', tagId: ids.habit })
      .expect(400);
    expect(folder.body.error?.code ?? folder.body.code).toBe('TAG_PRIVATE_NOT_SHARED_HERE');

    const rule = await as(author, request(server()).post('/categorization-rules'))
      .send({
        name: 'Habit rule',
        conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'example kiosk' }],
        result: { tagIds: [ids.habit] },
      })
      .expect(400);
    expect(rule.body.error?.code ?? rule.body.code).toBe('TAG_PRIVATE_NOT_SHARED_HERE');
  });

  it('keeps the private tag’s name out of the audit trail', async () => {
    const rows: Array<{ diff: unknown }> = await dataSource.query(
      'SELECT diff FROM audit_events WHERE workspace_id = $1',
      [author.workspaceId],
    );
    expect(JSON.stringify(rows)).not.toContain(HABIT);
    expect(JSON.stringify(rows)).toContain(SHARED);
  });

  it('leaves private tags out of a backup, and their links have nothing to point at', async () => {
    const { collections } = await backups.collect(author.workspaceId);
    const tagIds = (collections.tags as Array<{ id: string }>).map(tag => tag.id);
    expect(tagIds).toContain(ids.shared);
    expect(tagIds).not.toContain(ids.habit);
  });

  it('takes a member’s private tags with them when they leave the workspace', async () => {
    const theirs = (
      await as(partner, request(server()).post('/tags'))
        .send({ name: `Their Habit ${stamp}`, isPrivate: true })
        .expect(201)
    ).body.id;
    await dataSource.query('DELETE FROM workspace_members WHERE id = $1', [partnerMemberId]);
    const [{ count }] = await dataSource.query('SELECT COUNT(*)::int AS count FROM tags WHERE id = $1', [
      theirs,
    ]);
    expect(count).toBe(0);
  });
});
