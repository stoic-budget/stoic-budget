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
 * A private row is its owner's to change. Reading it, everybody else gets the
 * date and the amount and nothing more (transaction-privacy.e2e-spec); writing
 * it, they get "not found" on every route, even as an admin: no comment, no
 * tag, no payee, no link, no delete, and no turning the privacy off.
 */
describe('Writes to another member’s private row (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `privw-owner-${stamp}@example.com`,
    partner: `privw-partner-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let ownerMemberId: string;
  let categoryId: string;
  let otherCategoryId: string;
  let sharedTag: string;
  let goalId: string;
  let walletId: string;
  let sharedRow: string;
  let incomeRow: string;
  let booked = 0;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  /** A fresh row of the owner's, each with its own amount so no two look alike. */
  async function book(merchant: string): Promise<string> {
    booked += 1;
    const statement = await as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', String(100 + booked))
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-12-14')
      .expect(201);
    const listed = await as(
      owner,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  async function privateRow(): Promise<string> {
    const id = await book(`Example Jeweller - Ring ${booked + 1}`);
    await as(owner, request(server()).put(`/transactions/${id}`))
      .send({ ownerMemberId })
      .expect(200);
    await as(owner, request(server()).put(`/transactions/${id}`))
      .send({ isPrivate: true, comments: 'Anniversary gift' })
      .expect(200);
    return id;
  }

  /** Everything a write could change about the row, as stored. */
  async function stored(id: string): Promise<unknown> {
    const [row] = await dataSource.query(
      `SELECT t.comments, t.is_private, t.owner_member_id, t.payee_id, t.category_id,
              t.amount, t.is_verified, t.is_duplicate, t.transfer_pair_id,
              t.reimbursement_of_id, t.duplicate_of_id, t.investment_account_id,
              (SELECT array_agg(tag_id ORDER BY tag_id) FROM transaction_tags
                WHERE transaction_id = t.id) AS tags,
              (SELECT count(*) FROM goal_contributions WHERE transaction_id = t.id) AS goals
         FROM transactions t WHERE t.id = $1`,
      [id],
    );
    return row ?? null;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Privacy Owner');
    await dataSource.query("UPDATE workspaces SET currency = 'EUR' WHERE id = $1", [
      owner.workspaceId,
    ]);
    partner = await registerAccount(app, emails.partner, 'Privacy Partner');
    // An admin: the role that may do everything else in the workspace.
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
    [{ id: ownerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );

    const categories = await as(owner, request(server()).get('/categories?type=expense')).expect(
      200,
    );
    [{ id: categoryId }, { id: otherCategoryId }] = categories.body;
    sharedTag = (
      await as(owner, request(server()).post('/tags'))
        .send({ name: `Example Label ${stamp}` })
        .expect(201)
    ).body.id;
    goalId = (
      await as(owner, request(server()).post('/goals'))
        .send({ name: 'Example Goal', targetAmount: 500 })
        .expect(201)
    ).body.id;
    // Saved enough for the row the owner links to it (#1937).
    await as(owner, request(server()).post(`/goals/${goalId}/contributions`))
      .send({ amount: 500 })
      .expect(201);
    walletId = (
      await as(owner, request(server()).post('/wallets'))
        .send({ name: 'Example Savings', currency: 'EUR' })
        .expect(201)
    ).body.id;
    sharedRow = await book('Example Shop - Lamp');
    // Money back in: a refund needs an income row, which no manual entry books.
    incomeRow = await book('Example Payer - Refund');
    await dataSource.query(
      `UPDATE transactions SET transaction_type = 'income', credit = amount, debit = 0 WHERE id = $1`,
      [incomeRow],
    );
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  /** A row flagged as a duplicate, so the inbox would have something to resolve. */
  const flagDuplicate = (id: string) =>
    dataSource.query('UPDATE transactions SET is_duplicate = true WHERE id = $1', [id]);

  /**
   * The partner's call, the answer it gets, and the row left exactly as it
   * was; `prepare` puts the row where the call would otherwise change it.
   */
  const refused: Array<
    [string, (id: string) => request.Test, number, ((id: string) => Promise<unknown>)?]
  > = [
    [
      'edit the comment',
      id => as(partner, request(server()).put(`/transactions/${id}`)).send({ comments: 'Seen' }),
      404,
    ],
    [
      'turn the privacy off',
      id => as(partner, request(server()).put(`/transactions/${id}`)).send({ isPrivate: false }),
      404,
    ],
    [
      'change the amount',
      id => as(partner, request(server()).put(`/transactions/${id}`)).send({ debit: 1 }),
      404,
    ],
    [
      'set the tags',
      id =>
        as(partner, request(server()).put(`/transactions/${id}/tags`)).send({ tagIds: [sharedTag] }),
      404,
    ],
    [
      'set the payee',
      id =>
        as(partner, request(server()).put(`/transactions/${id}/payee`)).send({
          name: 'Example Payee',
        }),
      404,
    ],
    [
      'count it toward a goal',
      id => as(partner, request(server()).put(`/transactions/${id}/goal`)).send({ goalId }),
      404,
    ],
    [
      'move it to an account',
      id =>
        as(partner, request(server()).post(`/transactions/${id}/transfer-to-account`)).send({
          walletId,
        }),
      404,
    ],
    [
      'pair it as a transfer',
      id =>
        // Money out and money in, so a pair is what the service would write.
        as(partner, request(server()).post(`/transactions/${incomeRow}/link-transfer`)).send({
          otherId: id,
        }),
      404,
    ],
    [
      'link a refund to it',
      id =>
        as(partner, request(server()).post(`/transactions/${incomeRow}/link-reimbursement`)).send({
          expenseId: id,
        }),
      404,
    ],
    [
      'merge it as a duplicate',
      id =>
        as(partner, request(server()).post('/transactions/duplicates/merge')).send({
          transactionIds: [sharedRow, id],
        }),
      404,
    ],
    [
      'mark it a duplicate',
      id =>
        as(partner, request(server()).post('/transactions/duplicates/mark')).send({
          groups: [{ masterId: sharedRow, duplicateIds: [id] }],
        }),
      404,
    ],
    [
      'unmark it as a duplicate',
      id => as(partner, request(server()).post(`/transactions/${id}/unmark-duplicate`)).send({}),
      404,
      flagDuplicate,
    ],
    [
      'resolve it in the review inbox',
      id =>
        as(partner, request(server()).post(`/review-inbox/duplicates/${id}/resolve`)).send({
          decision: 'keep',
        }),
      404,
      flagDuplicate,
    ],
    [
      'delete it',
      id => as(partner, request(server()).delete(`/transactions/${id}`)),
      404,
    ],
    [
      'delete it among others',
      id =>
        as(partner, request(server()).post('/transactions/bulk-delete')).send({
          ids: [sharedRow, id],
        }),
      404,
    ],
    // The routes over many rows leave this one out and change the rest.
    [
      'edit it among others',
      id =>
        as(partner, request(server()).post('/transactions/bulk-update')).send({
          ids: [id],
          updates: { comments: 'Seen' },
        }),
      200,
    ],
    [
      'tag it among others',
      id =>
        as(partner, request(server()).post('/transactions/bulk-annotate')).send({
          ids: [id],
          addTagIds: [sharedTag],
        }),
      200,
    ],
    [
      'confirm it in the review inbox',
      id =>
        as(partner, request(server()).post('/review-inbox/transactions/approve')).send({
          ids: [id],
          categoryId: otherCategoryId,
        }),
      200,
    ],
  ];

  it.each(refused)('lets nobody else %s', async (_name, call, status, prepare) => {
    const id = await privateRow();
    await prepare?.(id);
    const before = await stored(id);

    await call(id).expect(status);

    expect(await stored(id)).toEqual(before);
  });

  it('unpairs no transfer one leg of which is somebody else’s private row', async () => {
    const id = await privateRow();
    const moved = await as(owner, request(server()).post(`/transactions/${id}/transfer-to-account`))
      .send({ walletId })
      .expect(200);
    const [{ id: otherLeg }] = await dataSource.query(
      'SELECT id FROM transactions WHERE transfer_pair_id = $1 AND id <> $2',
      [(await stored(id) as { transfer_pair_id: string }).transfer_pair_id, id],
    );
    expect(moved.body).toBeTruthy();
    const before = await stored(id);

    await as(partner, request(server()).post(`/transactions/${otherLeg}/unlink-transfer`)).expect(
      404,
    );

    expect(await stored(id)).toEqual(before);
  });

  it('counts the row it left out of a bulk tag, without saying what it holds', async () => {
    const id = await privateRow();

    const res = await as(partner, request(server()).post('/transactions/bulk-annotate'))
      .send({ ids: [sharedRow, id], addTagIds: [sharedTag] })
      .expect(200);

    expect(res.body).toEqual({ updated: 1, skippedPrivate: 1, skippedTooLong: 0 });
  });

  it('keeps a private row in Private when the payee’s category is applied to its rows', async () => {
    const id = await privateRow();
    const { payee_id: payeeId } = (await stored(id)) as { payee_id: string };
    const twin = await book(`Example Jeweller - Ring ${booked}`);
    // Both rows of the payee wait for a category, so applying the pin could reach either.
    await dataSource.query(
      "UPDATE transactions SET payee_id = $1, category_source = 'default' WHERE id = ANY($2::uuid[])",
      [payeeId, [id, twin]],
    );
    await as(owner, request(server()).patch(`/payees/${payeeId}`))
      .send({ mode: 'always', categoryId: otherCategoryId })
      .expect(200);
    const before = await stored(id);

    // Not even its owner: the category it shows everybody is Private.
    await as(owner, request(server()).post(`/payees/${payeeId}/apply-category`)).expect(201);

    expect(await stored(id)).toEqual(before);
    expect(((await stored(twin)) as { category_id: string }).category_id).toBe(otherCategoryId);
  });

  it('flags no private twin of a shared row as its duplicate', async () => {
    const shared = await book('Example Shop - Wireless Buds');
    const twin = await privateRow();
    // The same purchase twice, so the duplicate finder groups them.
    await dataSource.query(
      `UPDATE transactions t SET counterparty_name = s.counterparty_name, amount = s.amount,
              debit = s.debit, payment_purpose = s.payment_purpose,
              transaction_date = s.transaction_date
         FROM transactions s WHERE s.id = $1 AND t.id = $2`,
      [shared, twin],
    );
    const before = await stored(twin);

    // The body names only the shared row; the server's group brings the twin along.
    await as(partner, request(server()).post('/transactions/duplicates/mark'))
      .send({ groups: [{ masterId: shared, duplicateIds: [shared] }] })
      .expect(404);

    expect(await stored(twin)).toEqual(before);
  });

  it('attaches no receipt of the partner to it', async () => {
    const id = await privateRow();
    const before = await stored(id);
    const [{ id: receiptId }] = await dataSource.query(
      `INSERT INTO receipts (user_id, workspace_id, subject, sender, received_at, status, parsed_data)
       VALUES ($1, $2, 'Example receipt', 'shop@example.com', now(), 'parsed', $3::jsonb)
       RETURNING id`,
      [
        partner.userId,
        owner.workspaceId,
        JSON.stringify({ categoryId: otherCategoryId, amount: 1, vendor: 'Example Shop' }),
      ],
    );

    await as(partner, request(server()).post(`/receipts/${receiptId}/approve`))
      .send({ transactionId: id })
      .expect(404);

    expect(await stored(id)).toEqual(before);
  });

  it('counts it toward nobody else’s investment account', async () => {
    const id = await privateRow();
    const before = await stored(id);
    const account = await as(partner, request(server()).post('/investments/accounts'))
      .send({ name: 'Example Broker', kind: 'investment' })
      .expect(201);

    await as(partner, request(server()).post('/investments/contributions'))
      .send({ transactionId: id, accountId: account.body.id })
      .expect(404);
    await as(partner, request(server()).delete(`/investments/contributions/${id}`)).expect(404);

    expect(await stored(id)).toEqual(before);
  });

  it('keeps it in Private when the statement’s rows get suggestions', async () => {
    const id = await privateRow();
    // As an imported row would be: unconfirmed, filed by a keyword.
    await dataSource.query(
      "UPDATE transactions SET category_source = 'keyword', is_verified = false WHERE id = $1",
      [id],
    );
    const { payee_id: payeeId } = (await stored(id)) as { payee_id: string };
    await as(owner, request(server()).patch(`/payees/${payeeId}`))
      .send({ mode: 'always', categoryId: otherCategoryId })
      .expect(200);
    const [{ statement_id: statementId }] = await dataSource.query(
      'SELECT statement_id FROM transactions WHERE id = $1',
      [id],
    );
    const before = await stored(id);

    // Not even its owner opening the statement takes it out of Private.
    await as(owner, request(server()).post(`/classification/statements/${statementId}/suggestions`));
    await as(partner, request(server()).post(`/classification/statements/${statementId}/suggestions`));

    expect(await stored(id)).toEqual(before);
  });

  it('lets no workspace admin roll back a change to it', async () => {
    const id = await privateRow();
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'update'
        ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    const before = await stored(id);
    // Rollback is the owner's and the admins' (#1774): an admin still finds no private row.
    const setRole = (role: string) =>
      dataSource.query(
        'UPDATE workspace_members SET role = $1 WHERE workspace_id = $2 AND user_id = $3',
        [role, owner.workspaceId, partner.userId],
      );
    const [{ role: partnerRole }] = await dataSource.query(
      'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, partner.userId],
    );
    await setRole('admin');
    try {
      await as(partner, request(server()).post(`/audit-events/${event.id}/rollback`))
        .send({})
        .expect(404);
    } finally {
      await setRole(partnerRole);
    }

    expect(await stored(id)).toEqual(before);
  });

  it('deletes no shared leg of a transfer whose other leg is somebody else’s private row', async () => {
    const id = await privateRow();
    await as(owner, request(server()).post(`/transactions/${id}/transfer-to-account`))
      .send({ walletId })
      .expect(200);
    const { transfer_pair_id: pairId } = (await stored(id)) as { transfer_pair_id: string };
    const [{ id: otherLeg }] = await dataSource.query(
      'SELECT id FROM transactions WHERE transfer_pair_id = $1 AND id <> $2',
      [pairId, id],
    );
    const before = await stored(id);

    await as(partner, request(server()).delete(`/transactions/${otherLeg}`)).expect(404);
    await as(partner, request(server()).post('/transactions/bulk-delete'))
      .send({ ids: [otherLeg] })
      .expect(404);

    expect(await stored(id)).toEqual(before);
    expect(await stored(otherLeg)).not.toBeNull();
  });

  /** A shared income row of the private row's own amount, on another statement. */
  async function incomeLike(id: string, merchant: string): Promise<string> {
    const income = await book(merchant);
    await dataSource.query(
      `UPDATE transactions t SET transaction_type = 'income', credit = p.amount, debit = 0,
              amount = p.amount
         FROM transactions p WHERE p.id = $2 AND t.id = $1`,
      [income, id],
    );
    return income;
  }

  it('unlinks no full refund of it through the shared income row', async () => {
    const id = await privateRow();
    const income = await incomeLike(id, 'Example Payer - Full refund');
    await as(owner, request(server()).post(`/transactions/${income}/link-reimbursement`))
      .send({ expenseId: id })
      .expect(200);
    const before = await stored(id);

    await as(partner, request(server()).post(`/transactions/${income}/unlink-reimbursement`))
      .send({})
      .expect(404);

    expect(await stored(id)).toEqual(before);
  });

  it('keeps it in Private when its owner applies a rule to past rows', async () => {
    const id = await privateRow();
    // A category nobody chose: what a rule may replace on any other row.
    await dataSource.query("UPDATE transactions SET category_source = 'default' WHERE id = $1", [
      id,
    ]);
    const before = await stored(id);
    const rule = await as(owner, request(server()).post('/categorization-rules'))
      .send({
        name: 'Example jeweller',
        conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'example jeweller' }],
        result: { categoryId: otherCategoryId },
      })
      .expect(201);

    await as(owner, request(server()).post(`/categorization-rules/${rule.body.id}/apply`))
      .send({})
      .expect(200);

    expect(await stored(id)).toEqual(before);
  });

  it('pairs it as a transfer only when its owner looks for transfers', async () => {
    const id = await privateRow();
    const income = await incomeLike(id, 'Example Bank - Incoming');
    // Two accounts of the household, so the legs read as money moved between them.
    const legs: Array<{ statement_id: string }> = await dataSource.query(
      'SELECT statement_id FROM transactions WHERE id = ANY($1::uuid[]) ORDER BY id = $2',
      [[id, income], id],
    );
    for (const [index, leg] of legs.entries()) {
      await dataSource.query('UPDATE statements SET account_number = $2 WHERE id = $1', [
        leg.statement_id,
        `EX-ACCOUNT-${index}-${stamp}`,
      ]);
    }
    const before = await stored(id);

    await as(partner, request(server()).post('/transactions/transfers/detect')).send({}).expect(200);
    expect(await stored(id)).toEqual(before);

    await as(owner, request(server()).post('/transactions/transfers/detect')).send({}).expect(200);
    expect(((await stored(id)) as { transfer_pair_id: string | null }).transfer_pair_id).not.toBeNull();
  });

  it('still lets the owner do all of it', async () => {
    const id = await privateRow();

    await as(owner, request(server()).put(`/transactions/${id}/tags`))
      .send({ tagIds: [sharedTag] })
      .expect(200);
    await as(owner, request(server()).put(`/transactions/${id}/goal`)).send({ goalId }).expect(200);
    await as(owner, request(server()).post('/review-inbox/transactions/approve'))
      .send({ ids: [id] })
      .expect(200, { approved: 1, held: 0, heldStatements: [], heldStatementsInTrash: 0 });
    await as(owner, request(server()).put(`/transactions/${id}`))
      .send({ comments: 'Wrapped' })
      .expect(200);
    expect(await stored(id)).toMatchObject({
      comments: 'Wrapped',
      is_private: true,
      is_verified: true,
      tags: [sharedTag],
      goals: '1',
    });

    await as(owner, request(server()).delete(`/transactions/${id}`)).expect(204);
    expect(await stored(id)).toBeNull();
  });
});
