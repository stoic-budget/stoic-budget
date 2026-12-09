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
import {
  DAY_A,
  DAY_B,
  LAST_MONTH,
  LAST_MONTH_END,
  type MoneyFixture,
  seedMoneyFixture,
  stubRateProviders,
  UNRATED_MONTH,
  UNRATED_MONTH_END,
} from './helpers/money-fixture';

/**
 * The Top tags table on the multi-currency money fixture: a row is in every tag it carries (its
 * own, its statement's), the overall total counts it once, and the figures are the reports' own
 * (each row at its day's rate, rounded on its own, a refund negative).
 */
describe('Top leaderboard by tag (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let fixture: MoneyFixture;
  let partner: E2eAccount;
  let other: E2eAccount;
  const stamp = Date.now();
  const emails = {
    owner: `top-tags-owner-${stamp}@example.com`,
    partner: `top-tags-partner-${stamp}@example.com`,
    other: `top-tags-other-${stamp}@example.com`,
  };
  const tagIds = { trip: '', work: '', all: '' };
  const ids = { two: '', statementTagged: '', refund: '', yen: '', unrated: '' };
  const url = (groupBy: string, type: string, from: string, to: string, extra = '') =>
    `/reports/top-leaderboard?groupBy=${groupBy}&type=${type}&dateFrom=${from}&dateTo=${to}${extra}`;
  const tags = (type = 'expense', extra = '') =>
    fixture.get(url('tag', type, `${LAST_MONTH}-01`, LAST_MONTH_END, extra));
  const asPartner = (req: request.Test) =>
    req.set('Authorization', `Bearer ${partner.token}`).set('x-workspace-id', fixture.owner.workspaceId);
  const rowOf = (answer: any, label: string, channel?: string) =>
    answer.rows.find(
      (row: any) => row.label === label && (!channel || row.sourceChannel === channel),
    );
  const round2 = (value: number) => Math.round(value * 100) / 100;

  const txId = (where: string, params: unknown[] = []): Promise<string> =>
    dataSource
      .query(
        `SELECT id FROM transactions WHERE workspace_id = $1 AND ${where} ORDER BY id LIMIT 1`,
        [fixture.owner.workspaceId, ...params],
      )
      .then(rows => rows[0].id);
  const tagTx = (transactionId: string, tagId: string) =>
    dataSource.query('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES ($1, $2)', [
      transactionId,
      tagId,
    ]);

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    fixture = await seedMoneyFixture(app, dataSource, emails.owner);
    const { owner, categories } = fixture;
    partner = await registerAccount(app, emails.partner, 'Member Two');
    const invite = await fixture
      .as(request(app.getHttpServer()).post(`/workspaces/${owner.workspaceId}/invitations`))
      .send({ email: partner.email, role: 'member', permissions: { canEditStatements: true } })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);

    tagIds.trip = (await fixture.post('/tags', { name: 'Trip' })).id;
    tagIds.work = (await fixture.post('/tags', { name: 'Work' })).id;
    tagIds.all = (await fixture.post('/tags', { name: 'Everything' })).id;
    const food = `category_id = '${categories.food}'`;
    ids.two = await txId(`${food} AND currency = 'KWD' AND amount = 1.005 AND transaction_date = $2`, [
      DAY_A,
    ]);
    ids.statementTagged = await txId(
      `${food} AND currency = 'KWD' AND amount = 2.675 AND transaction_date = $2`,
      [DAY_A],
    );
    ids.refund = await txId(`${food} AND transaction_type = 'income' AND transaction_date = $2`, [
      DAY_B,
    ]);
    ids.yen = await txId(`${food} AND currency = 'JPY'`);
    // Two tags on one row; a statement's tag reaches its row; a refund is tagged; every Food row
    // carries Everything; the rest of the month stays untagged.
    await tagTx(ids.two, tagIds.trip);
    await tagTx(ids.two, tagIds.work);
    await dataSource.query(
      `INSERT INTO statement_tags (statement_id, tag_id)
         SELECT statement_id, $2 FROM transactions WHERE id = $1`,
      [ids.statementTagged, tagIds.work],
    );
    await tagTx(ids.refund, tagIds.work);
    await dataSource.query(
      `INSERT INTO transaction_tags (transaction_id, tag_id)
         SELECT id, $2 FROM transactions WHERE workspace_id = $1 AND ${food}
           AND transaction_date >= $3::date AND transaction_date <= $4::date`,
      [owner.workspaceId, tagIds.all, `${LAST_MONTH}-01`, LAST_MONTH_END],
    );
    // The 500 in the currency with no rate stays untagged until a test tags it.
    ids.unrated = await txId(`currency = 'ZZM'`);

    // Another workspace's tag of the same name, on its own spending.
    other = await registerAccount(app, emails.other, 'Member Three');
    const otherAs = (req: request.Test) =>
      req.set('Authorization', `Bearer ${other.token}`).set('x-workspace-id', other.workspaceId);
    await otherAs(request(app.getHttpServer()).patch(`/workspaces/${other.workspaceId}`))
      .send({ currency: 'EUR' })
      .expect(200);
    const otherTag = (
      await otherAs(request(app.getHttpServer()).post('/tags')).send({ name: 'Trip' }).expect(201)
    ).body.id;
    const otherCategory = (
      await otherAs(request(app.getHttpServer()).post('/categories'))
        .send({ name: `Other ${stamp}`, type: 'expense' })
        .expect(201)
    ).body.id;
    await otherAs(request(app.getHttpServer()).post('/statements/manual-expense'))
      .field('amount', '999')
      .field('currency', 'EUR')
      .field('merchant', 'Other Workspace Shop')
      .field('categoryId', otherCategory)
      .field('date', DAY_A)
      .expect(201);
    await dataSource.query(
      `INSERT INTO transaction_tags (transaction_id, tag_id)
         SELECT id, $2 FROM transactions WHERE workspace_id = $1`,
      [other.workspaceId, otherTag],
    );
    // And a row of this workspace carrying that other tag by a forged link: it must not count.
    await tagTx(ids.yen, otherTag);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const workspaceId of [fixture?.owner.workspaceId, other?.workspaceId]) {
        if (workspaceId) {
          await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [workspaceId]);
        }
      }
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('files a row under each tag it carries, a statement’s tag too, and nets a refund', async () => {
    const answer = await tags();
    // 1.005 KWD at 1 rounds to 1.01 and 2.675 to 2.68; the 0.335 KWD refund at 3 is 1.005, i.e. -1.01.
    expect(rowOf(answer, 'Trip').total).toBe(1.01);
    expect(rowOf(answer, 'Work', 'receipt').total).toBe(3.69);
    expect(rowOf(answer, 'Work', 'bank')).toMatchObject({ total: -1.01, count: 1 });
    expect(rowOf(answer, 'Trip').count).toBe(1);
    expect(answer.groupBy).toBe('tag');
    expect(answer.missing).toEqual([]);
  });

  it('counts a row once in the total and the operations, whatever number of tags it has', async () => {
    const answer = await tags();
    const sum = round2(answer.rows.reduce((total: number, row: any) => total + row.total, 0));
    // The rows add the two-tag row to Trip, Work and Everything; the total does not.
    expect(sum).toBeGreaterThan(answer.totals.total);
    expect(answer.totals.total).toBe(16.43);
    expect(answer.totals.operations).toBe(6);
    expect(answer.count).toBe(6);
    expect(answer.totals.statementTotal).toBe(16.43);
  });

  it('agrees with the reports on the rows the tags cover', async () => {
    const answer = await tags();
    // Everything is on all of Food: the category, the cash-flow map and the dashboard say 16.43.
    const everything = answer.rows
      .filter((row: any) => row.label === 'Everything')
      .reduce((total: number, row: any) => total + row.total, 0);
    const month = await fixture.get(
      `/reports/cash-flow-map?dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}`,
    );
    const foodNode = month.expense.categories.find((node: any) => node.name.startsWith('Food '));
    expect(round2(everything)).toBe(foodNode.amount);
    expect(answer.totals.total).toBe(foodNode.amount);
    const topCategories = await fixture.get(
      `/reports/top-categories?dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}`,
    );
    const foodTop = topCategories.categories.find((entry: any) => entry.name.startsWith('Food '));
    expect(answer.totals.total).toBeCloseTo(foodTop.amount, 10);
    const byTag = await fixture.get(
      `/reports/spend-flow?dateFrom=${LAST_MONTH}-01&dateTo=${LAST_MONTH_END}&type=expense&groupBy=tag`,
    );
    for (const label of ['Trip', 'Work', 'Everything']) {
      const node = byTag.nodes.find((entry: any) => entry.kind === 'tag' && entry.name === label);
      const mine = answer.rows
        .filter((row: any) => row.label === label)
        .reduce((total: number, row: any) => total + row.total, 0);
      expect(round2(mine)).toBe(node.amount);
    }
  });

  it('leaves a row with no tag out of every figure', async () => {
    const answer = await tags();
    // 17.56 is the month's spending; the tagged part is all of Food, 16.43. Travel is untagged.
    expect(answer.totals.total).toBeLessThan(
      (await fixture.get(url('category', 'expense', `${LAST_MONTH}-01`, LAST_MONTH_END))).totals
        .total,
    );
    expect(JSON.stringify(answer)).not.toContain('Travel');
    const income = await tags('income');
    expect(income.totals.total).toBe(0);
    expect(income.count).toBe(0);
  });

  it('never carries another workspace’s tag or rows, and a forged link to it counts nothing', async () => {
    const answer = await tags();
    expect(JSON.stringify(answer)).not.toContain('Other Workspace Shop');
    expect(answer.totals.total).toBe(16.43);
    // The yen row has Everything and the other workspace's Trip: Trip is still the one row's 1.01.
    expect(rowOf(answer, 'Trip').total).toBe(1.01);
    expect(answer.rows.every((row: any) => row.total < 100)).toBe(true);
    const theirs = await request(app.getHttpServer())
      .get(url('tag', 'expense', `${LAST_MONTH}-01`, LAST_MONTH_END))
      .set('Authorization', `Bearer ${other.token}`)
      .set('x-workspace-id', other.workspaceId)
      .expect(200);
    expect(theirs.body.rows.map((row: any) => [row.label, row.total])).toEqual([['Trip', 999]]);
  });

  it('lists the operations behind a tag row, and a row with two tags is in both', async () => {
    const answer = await tags();
    const trip = rowOf(answer, 'Trip');
    const work = rowOf(answer, 'Work', 'receipt');
    const tripRecords = (await tags('expense', `&rowId=${encodeURIComponent(trip.id)}`)).records;
    const workRecords = (await tags('expense', `&rowId=${encodeURIComponent(work.id)}`)).records;
    expect(tripRecords.map((record: any) => [record.id, record.amount, record.currency])).toEqual([
      [ids.two, 1.005, 'KWD'],
    ]);
    expect(workRecords.map((record: any) => record.id).sort()).toEqual(
      [ids.two, ids.statementTagged].sort(),
    );
  });

  it('hides another member’s private row with its tags, and shows it to its owner', async () => {
    const [{ id: partnerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [fixture.owner.workspaceId, partner.userId],
    );
    await dataSource.query(
      'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE id = $1',
      [ids.yen, partnerMemberId],
    );
    try {
      // 100 JPY at 0.00625 is 0.63: the owner of the workspace does not read which tag it carries.
      const seen = await tags();
      expect(rowOf(seen, 'Everything', 'receipt').total).toBe(round2(17.44 - 0.63));
      expect(seen.totals.total).toBe(round2(16.43 - 0.63));
      const mine = (
        await asPartner(request(app.getHttpServer()).get(url('tag', 'expense', `${LAST_MONTH}-01`, LAST_MONTH_END)))
          .expect(200)
      ).body;
      expect(rowOf(mine, 'Everything', 'receipt').total).toBe(17.44);
      expect(mine.totals.total).toBe(16.43);
    } finally {
      await dataSource.query(
        'UPDATE transactions SET is_private = false, owner_member_id = NULL WHERE id = $1',
        [ids.yen],
      );
    }
  });

  it('gives no figures, and names the day, once a tagged row is in a currency with no rate', async () => {
    const month = [`${UNRATED_MONTH}-01`, UNRATED_MONTH_END] as const;
    // Untagged, the unrated row is in no tag's figure: nothing to fix.
    const before = await fixture.get(url('tag', 'expense', ...month));
    expect(before.missing).toEqual([]);
    expect(before.count).toBe(0);
    await tagTx(ids.unrated, tagIds.trip);
    const after = await fixture.get(url('tag', 'expense', ...month));
    expect(after.totals).toBeNull();
    expect(after.comparison).toBeNull();
    expect(after.rows).toEqual([]);
    expect(after.count).toBe(1);
    expect(after.missing).toEqual([{ currency: 'ZZM', firstDay: `${UNRATED_MONTH}-16` }]);
  });
});
