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
 * An account its owner keeps private: what is booked to it from then on is born
 * hidden from the other members, exactly as if the owner had hidden each row.
 * Rows booked before, other accounts and the owner's own view are unchanged,
 * and only the owner may turn it on or off.
 */
describe('A private account (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `privacct-owner-${stamp}@example.com`,
    partner: `privacct-partner-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let ownerMemberId: string;
  let partnerMemberId: string;
  let categoryId: string;
  let booked = 0;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  async function wallet(account: E2eAccount, body: Record<string, unknown>, status = 201) {
    const res = await as(account, request(server()).post('/wallets'))
      .send({ currency: 'EUR', ...body })
      .expect(status);
    return res.body;
  }

  /** A row booked to the account by the owner; returns its id. */
  async function book(walletId: string, merchant: string): Promise<string> {
    booked += 1;
    const statement = await as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', String(10 + booked))
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('walletId', walletId)
      .field('date', '2026-12-14')
      .expect(201);
    const listed = await as(
      owner,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  async function stored(id: string) {
    const [row] = await dataSource.query(
      `SELECT is_private, owner_member_id, category_id, private_category_id
         FROM transactions WHERE id = $1`,
      [id],
    );
    return row;
  }

  async function seenBy(account: E2eAccount, id: string) {
    const res = await as(account, request(server()).get(`/transactions/${id}`)).expect(200);
    return res.body;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Account Owner');
    await dataSource.query("UPDATE workspaces SET currency = 'EUR' WHERE id = $1", [
      owner.workspaceId,
    ]);
    partner = await registerAccount(app, emails.partner, 'Account Partner');
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'admin' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    const members = await dataSource.query(
      'SELECT id, user_id FROM workspace_members WHERE workspace_id = $1',
      [owner.workspaceId],
    );
    ownerMemberId = members.find((m: { user_id: string }) => m.user_id === owner.userId).id;
    partnerMemberId = members.find((m: { user_id: string }) => m.user_id === partner.userId).id;
    const categories = await as(owner, request(server()).get('/categories?type=expense')).expect(
      200,
    );
    categoryId = categories.body[0].id;
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('books new rows hidden, leaves the owner’s view and other accounts alone', async () => {
    const personal = await wallet(owner, {
      name: 'Example Personal',
      ownerMemberId,
      keepPrivate: true,
    });
    expect(personal.keepPrivate).toBe(true);
    const shared = await wallet(owner, { name: 'Example Joint' });
    expect(shared.keepPrivate).toBe(false);

    const hidden = await book(personal.id, 'Example Jeweller - Ring');
    const open = await book(shared.id, 'Example Grocer - Weekly shop');

    expect(await stored(hidden)).toMatchObject({
      is_private: true,
      owner_member_id: ownerMemberId,
      private_category_id: categoryId,
    });
    expect((await stored(hidden)).category_id).not.toBe(categoryId);
    expect(await stored(open)).toMatchObject({ is_private: false, private_category_id: null });

    // The partner sees the amount and the date and nothing of the payee.
    expect(await seenBy(partner, hidden)).toMatchObject({ counterpartyName: '—' });
    expect(await seenBy(partner, open)).toMatchObject({
      counterpartyName: 'Example Grocer - Weekly shop',
    });
    // Nor does the merchant's name turn up on the Payees page.
    const payees = await as(partner, request(server()).get('/payees')).expect(200);
    expect(JSON.stringify(payees.body)).not.toContain('Jeweller');
    // The owner sees all of it, with the category they chose.
    expect(await seenBy(owner, hidden)).toMatchObject({
      counterpartyName: 'Example Jeweller - Ring',
    });
  });

  it('does not reach back: rows booked before the switch stay as they were', async () => {
    const account = await wallet(owner, { name: 'Example Later', ownerMemberId });
    const before = await book(account.id, 'Example Shop - Before');
    await as(owner, request(server()).put(`/wallets/${account.id}`))
      .send({ keepPrivate: true })
      .expect(200);
    const after = await book(account.id, 'Example Shop - After');
    expect(await stored(before)).toMatchObject({ is_private: false });
    expect(await stored(after)).toMatchObject({ is_private: true });
    // The owner can still bring one row back out, as with any hidden row.
    await as(owner, request(server()).put(`/transactions/${after}`))
      .send({ isPrivate: false })
      .expect(200);
    expect(await stored(after)).toMatchObject({ is_private: false, category_id: categoryId });
  });

  it('is the owner’s alone to turn on or off, and needs an owner', async () => {
    const mine = await wallet(owner, { name: 'Example Mine', ownerMemberId, keepPrivate: true });
    // Another member, even an admin, can neither make an account private for its owner…
    const plain = await wallet(owner, { name: 'Example Plain', ownerMemberId });
    await as(partner, request(server()).put(`/wallets/${plain.id}`))
      .send({ keepPrivate: true })
      .expect(400);
    // …nor stop the owner's privacy, nor claim an account that is nobody's.
    await as(partner, request(server()).put(`/wallets/${mine.id}`))
      .send({ keepPrivate: false })
      .expect(400);
    await wallet(partner, { name: 'Example Nobody', keepPrivate: true }, 400);
    await wallet(partner, { name: 'Example Theirs', ownerMemberId, keepPrivate: true }, 400);
    // Saving the form again with the same value is not a change.
    await as(partner, request(server()).put(`/wallets/${mine.id}`))
      .send({ name: 'Example Mine, renamed', keepPrivate: true })
      .expect(200);
    const [{ keep_private: still }] = await dataSource.query(
      'SELECT keep_private FROM wallets WHERE id = $1',
      [mine.id],
    );
    expect(still).toBe(true);
  });

  it('is cleared when the account changes hands, so a new owner starts open', async () => {
    const account = await wallet(owner, { name: 'Example Handover', ownerMemberId, keepPrivate: true });
    const handed = await as(owner, request(server()).put(`/wallets/${account.id}`))
      .send({ ownerMemberId: partnerMemberId })
      .expect(200);
    expect(handed.body).toMatchObject({ ownerMemberId: partnerMemberId, keepPrivate: false });
    const row = await book(account.id, 'Example Shop - Handed over');
    expect(await stored(row)).toMatchObject({ is_private: false });

    const shared = await wallet(owner, { name: 'Example Household', ownerMemberId, keepPrivate: true });
    const back = await as(owner, request(server()).put(`/wallets/${shared.id}`))
      .send({ ownerMemberId: null })
      .expect(200);
    expect(back.body).toMatchObject({ ownerMemberId: null, keepPrivate: false });
  });
});
