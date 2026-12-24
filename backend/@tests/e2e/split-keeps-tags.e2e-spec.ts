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
 * A split does not change the total of a tag set on the transaction, a member's
 * private tag included: every part carries the tags of the row it came from, and
 * undoing the split gives the merged row every part's tags (#1857). Another
 * member's private tag, which the person undoing cannot see, is kept too, also
 * on a group split before #1857 whose tags sit on part 0 alone. Tags from an
 * attached receipt are not covered (#1916).
 */
describe('Split keeps tags (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `split-tags-${stamp}@example.com`,
    partner: `split-tags-partner-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let categoryId: string;
  const TOTAL = 120;
  const PARTS = [80, 40];

  const as = (req: request.Test, account = owner) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  async function bookExpense(merchant: string, amount: number): Promise<string> {
    const booked = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const listed = await as(
      request(server()).get(`/transactions?statementId=${booked.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  async function tag(name: string, isPrivate = false, account = owner): Promise<string> {
    return (
      await as(request(server()).post('/tags'), account).send({ name, isPrivate }).expect(201)
    ).body.id;
  }

  const tagRow = (transactionId: string, tagIds: string[], account = owner) =>
    as(request(server()).put(`/transactions/${transactionId}/tags`), account)
      .send({ tagIds })
      .expect(200);

  /** Books a 120 charge with these tags and splits it 80 + 40: [part 0, part 1]. */
  async function splitTagged(merchant: string, tagIds: string[]): Promise<[string, string]> {
    const charge = await bookExpense(merchant, TOTAL);
    await tagRow(charge, tagIds);
    return splitRow(charge);
  }

  /** Splits a 120 charge 80 + 40: [part 0, part 1]. */
  async function splitRow(charge: string): Promise<[string, string]> {
    const split = await as(request(server()).post(`/transactions/${charge}/split`))
      .send({ parts: PARTS.map(amount => ({ amount })) })
      .expect(200);
    const second = (split.body as Array<{ id: string }>).find(part => part.id !== charge);
    if (!second) throw new Error('the split made no second part');
    return [charge, second.id];
  }

  /** The tag ids on a row, as stored. */
  const tagsOf = async (transactionId: string): Promise<string[]> =>
    (
      await dataSource.query(
        'SELECT tag_id FROM transaction_tags WHERE transaction_id = $1 ORDER BY tag_id',
        [transactionId],
      )
    ).map((row: { tag_id: string }) => row.tag_id);

  /** What the tag page counts as spent. */
  const spentOn = async (tagId: string, account = owner): Promise<number> =>
    (await as(request(server()).get(`/tags/${tagId}/summary`), account).expect(200)).body.spent;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    partner = await registerAccount(app, emails.partner, 'Member Two');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'EUR' })
      .expect(200);
    const invite = await as(request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
      .send({
        email: partner.email,
        role: 'member',
        // Making a tag, even a private one, needs the categories permission.
        permissions: { canEditStatements: true, canEditCategories: true },
      })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    categoryId = (
      await as(request(server()).post('/categories'))
        .send({ name: `Travel ${stamp}`, type: 'expense' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, emails.owner);
      await deleteUserByEmail(dataSource, emails.partner);
    }
    await app.close();
  });

  it("gives every part the original's tags, so the tag still counts the whole amount", async () => {
    const trip = await tag(`Trip ${stamp}`);
    // A member's own tag counts on their tag page the same way.
    const mine = await tag(`Mine ${stamp}`, true);
    const parts = await splitTagged('ACME Travel - Flights', [trip, mine]);

    for (const part of parts) {
      expect(await tagsOf(part)).toEqual([trip, mine].sort());
    }
    expect(await spentOn(trip)).toBe(TOTAL);
    expect(await spentOn(mine)).toBe(TOTAL);
  });

  it('undoes the split of parts with the same tags, and the whole row keeps them', async () => {
    const trip = await tag(`Trip again ${stamp}`);
    const mine = await tag(`Mine again ${stamp}`, true);
    const [first] = await splitTagged('ACME Travel - Hotel', [trip, mine]);

    const merged = await as(request(server()).post(`/transactions/${first}/unsplit`)).expect(200);

    expect(merged.body.id).toBe(first);
    expect(await tagsOf(first)).toEqual([trip, mine].sort());
    expect(await spentOn(trip)).toBe(TOTAL);
    expect(await spentOn(mine)).toBe(TOTAL);
  });

  it("keeps another member's private tag on the merged row when any part had it", async () => {
    const trip = await tag(`Trip shared ${stamp}`);
    const [first, second] = await splitTagged('ACME Travel - Ferry', [trip]);
    // Member Two's own tags: one on both parts, one on the 40 part alone.
    const theirsOnBoth = await tag(`Theirs both ${stamp}`, true, partner);
    const theirsOnOne = await tag(`Theirs one ${stamp}`, true, partner);
    await tagRow(first, [trip, theirsOnBoth], partner);
    await tagRow(second, [trip, theirsOnBoth, theirsOnOne], partner);

    // Member One cannot see those tags; the merged row keeps them all the same.
    await as(request(server()).post(`/transactions/${first}/unsplit`)).expect(200);

    // The 40 part is gone, its tag is not.
    expect(await tagsOf(first)).toEqual([trip, theirsOnBoth, theirsOnOne].sort());
    expect(await spentOn(theirsOnBoth, partner)).toBe(TOTAL);
    expect(await spentOn(theirsOnOne, partner)).toBe(TOTAL);
  });

  it("keeps another member's private tag when a group split before #1857 is undone", async () => {
    // Only Member Two's private tag, which Member One, who undoes the split, cannot see.
    const charge = await bookExpense('ACME Travel - Taxi', TOTAL);
    const theirs = await tag(`Theirs old ${stamp}`, true, partner);
    await tagRow(charge, [theirs], partner);
    const [first, second] = await splitRow(charge);
    // A group split before #1857: the tags stayed on part 0 alone.
    await dataSource.query('DELETE FROM transaction_tags WHERE transaction_id = $1', [second]);
    expect(await spentOn(theirs, partner)).toBe(PARTS[0]);

    await as(request(server()).post(`/transactions/${first}/unsplit`)).expect(200);

    expect(await tagsOf(first)).toEqual([theirs]);
    expect(await spentOn(theirs, partner)).toBe(TOTAL);
  });
});
