import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  Transaction,
  TransferPairKind,
  TransferPairSource,
} from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A deleted row whose records changed since (#1774): it comes back as the
 * database itself lets go of a record (a payee merged away follows the
 * merge), or stays deleted with a named refusal (its owner left, its
 * statement is in the trash or gone), never "Couldn't roll back".
 * And a workspace entry nobody can roll back is refused alike for everyone.
 */
describe('Activity log rollback: what a deleted row comes back to (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `refs-owner-${stamp}@example.com`,
    admin: `refs-admin-${stamp}@example.com`,
    member: `refs-member-${stamp}@example.com`,
    other: `refs-other-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let admin: E2eAccount;
  let member: E2eAccount;
  let other: E2eAccount;
  let categoryId: string;

  const server = () => app.getHttpServer();
  const as = (req: request.Test, account = owner) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const rows = () => dataSource.getRepository(Transaction);
  const rollback = (eventId: string, account = owner) =>
    as(request(server()).post(`/audit-events/${eventId}/rollback`), account);

  async function book(merchant: string): Promise<Transaction> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '24.00')
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-07-03')
      .expect(201);
    return rows().findOneByOrFail({ statementId: statement.body.id });
  }

  async function latest(where: string): Promise<string> {
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE ${where} ORDER BY created_at DESC LIMIT 1`,
    );
    return event.id;
  }

  async function deleteRow(id: string): Promise<string> {
    await as(request(server()).delete(`/transactions/${id}`)).expect(204);
    return latest(`entity_id = '${id}' AND action = 'delete'`);
  }

  async function join(account: E2eAccount, role: string): Promise<void> {
    const invite = await as(request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
      .send({ email: account.email, role, permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${account.token}`)
      .expect(200);
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    admin = await registerAccount(app, emails.admin, 'Member Two');
    member = await registerAccount(app, emails.member, 'Member Three');
    other = await registerAccount(app, emails.other, 'Member Four');
    await join(admin, 'admin');
    await join(member, 'member');
    categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0]
      .id;
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('brings a row back under the payee its payee was merged into, its name kept', async () => {
    const row = await book('ACME Store - Merged');
    const target = await book('Example Market');
    expect(row.payeeId).toBeTruthy();
    const eventId = await deleteRow(row.id);
    await as(request(server()).post(`/payees/${target.payeeId}/merge`))
      .send({ sourceIds: [row.payeeId] })
      .expect(201);

    await rollback(eventId).expect(201);

    const back = await rows().findOneByOrFail({ id: row.id });
    expect(back.payeeId).toBe(target.payeeId);
    expect(back.counterpartyName).toBe('ACME Store - Merged');
  });

  it('brings a row back without a tax rate deleted since', async () => {
    const rate = await as(request(server()).post('/tax-rates'))
      .send({ name: `Example VAT ${stamp}`, rate: 7 })
      .expect(201);
    const row = await book('ACME Store - Taxed');
    await rows().update({ id: row.id }, { taxRateId: rate.body.id });
    const eventId = await deleteRow(row.id);
    await as(request(server()).delete(`/tax-rates/${rate.body.id}`)).expect(200);

    await rollback(eventId).expect(201);

    expect((await rows().findOneByOrFail({ id: row.id })).taxRateId).not.toBe(rate.body.id);
  });

  it('brings a shared row of a member who left back with no owner, and keeps a private one deleted', async () => {
    const shared = await book('ACME Store - Theirs');
    const kept = await book('ACME Store - Theirs privately');
    const [{ id: memberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, member.userId],
    );
    for (const row of [shared, kept]) {
      await as(request(server()).put(`/transactions/${row.id}`))
        .send({ ownerMemberId: memberId })
        .expect(200);
    }
    const sharedEntry = await deleteRow(shared.id);
    const privateEntry = await deleteRow(kept.id);
    // Their private row, as its delete entry recorded it.
    await dataSource.query(
      `UPDATE audit_events SET diff = jsonb_set(diff, '{before,isPrivate}', 'true') WHERE id = $1`,
      [privateEntry],
    );
    await as(
      request(server()).delete(`/workspaces/${owner.workspaceId}/members/${member.userId}`),
    ).expect(200);

    await rollback(sharedEntry).expect(201);
    expect(await rows().findOneByOrFail({ id: shared.id })).toMatchObject({ ownerMemberId: null });

    const refused = await rollback(privateEntry).expect(409);
    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_OWNER_LEFT');
    expect(await rows().findOneBy({ id: kept.id })).toBeNull();
  });

  it('brings a row back as a plain expense when its investment account was deleted', async () => {
    const account = await as(request(server()).post('/investments/accounts'))
      .send({ name: `Example Brokerage ${stamp}` })
      .expect(201);
    const row = await book('ACME Store - Invested');
    await rows().update(
      { id: row.id },
      {
        investmentAccountId: account.body.id,
        transferPairId: row.id,
        transferPairKind: TransferPairKind.INVESTMENT,
        transferPairSource: TransferPairSource.MANUAL,
      },
    );
    const eventId = await deleteRow(row.id);
    await as(request(server()).delete(`/investments/accounts/${account.body.id}`)).expect(204);

    await rollback(eventId).expect(201);

    expect(await rows().findOneByOrFail({ id: row.id })).toMatchObject({
      investmentAccountId: null,
      transferPairId: null,
      transferPairKind: null,
    });
  });

  it('refuses a fee row whose transfer is gone, in words', async () => {
    const parent = await book('ACME Store - Transfer');
    const fee = await book('ACME Store - Fee');
    await rows().update({ id: fee.id }, { transferFeeOfId: parent.id });
    const eventId = await deleteRow(fee.id);
    await deleteRow(parent.id);

    const refused = await rollback(eventId).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_PARENT_GONE');
    expect(await rows().findOneBy({ id: fee.id })).toBeNull();
  });

  it('refuses an interest row whose loan payment is gone, in words', async () => {
    const payment = await book('ACME Store - Loan payment');
    const interest = await book('ACME Store - Interest');
    // An interest row is deleted with its payment, not on its own: its delete
    // entry is written here as it would read, naming the payment.
    const eventId = await deleteRow(interest.id);
    await dataSource.query(
      `UPDATE audit_events SET diff = jsonb_set(diff, '{before,loanInterestOfId}', to_jsonb($2::text))
        WHERE id = $1`,
      [eventId, payment.id],
    );
    await deleteRow(payment.id);

    const refused = await rollback(eventId).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_PARENT_GONE');
    expect(await rows().findOneBy({ id: interest.id })).toBeNull();
  });

  it("never writes a delete entry's snapshot over another workspace's row", async () => {
    // Another workspace's row, and a delete entry here that names its id
    // (written straight into the trail: the app never writes one).
    const asOther = (req: request.Test) =>
      req.set('Authorization', `Bearer ${other.token}`).set('x-workspace-id', other.workspaceId);
    const [theirCategory] = (
      await asOther(request(server()).get('/categories?type=expense')).expect(200)
    ).body;
    const statement = await asOther(request(server()).post('/statements/manual-expense'))
      .field('categoryId', theirCategory.id)
      .field('amount', '61.00')
      .field('currency', 'EUR')
      .field('merchant', 'Example Market - Theirs')
      .field('date', '2026-07-04')
      .expect(201);
    const theirs = await rows().findOneByOrFail({ statementId: statement.body.id });
    const ours = await book('ACME Store - Forged');
    const real = await deleteRow(ours.id);
    const [{ id: forged }] = await dataSource.query(
      `INSERT INTO audit_events (workspace_id, actor_type, actor_id, actor_label, entity_type,
              entity_id, action, diff, meta, is_undoable, severity)
       SELECT workspace_id, actor_type, actor_id, actor_label, entity_type, $2::uuid, action,
              jsonb_set(diff, '{before,id}', to_jsonb($2::text)), meta, true, severity
         FROM audit_events WHERE id = $1 RETURNING id`,
      [real, theirs.id],
    );

    const refused = await rollback(forged).expect(422);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_FAILED');
    expect(await rows().findOneByOrFail({ id: theirs.id })).toMatchObject({
      workspaceId: other.workspaceId,
      statementId: statement.body.id,
      counterpartyName: theirs.counterpartyName,
    });
    expect(Number((await rows().findOneByOrFail({ id: theirs.id })).amount)).toBe(61);
    expect(await rows().findOneBy({ id: ours.id })).toBeNull();
  });

  it('answers a delete entry with no snapshot in plain words', async () => {
    const row = await book('ACME Store - No snapshot');
    const eventId = await deleteRow(row.id);
    await dataSource.query(`UPDATE audit_events SET diff = NULL WHERE id = $1`, [eventId]);
    const page = await as(request(server()).get('/audit-events?limit=200')).expect(200);
    const listed = page.body.data.find((event: { id: string }) => event.id === eventId);
    expect(listed.canRollBack).toBe(false);

    const refused = await rollback(eventId).expect(422);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_FAILED');
    expect(await rows().findOneBy({ id: row.id })).toBeNull();
  });

  it('refuses a row whose statement is in the trash until the statement is back', async () => {
    const row = await book('ACME Store - Trashed');
    const eventId = await deleteRow(row.id);
    await as(request(server()).post(`/statements/${row.statementId}/trash`)).expect(200);

    const refused = await rollback(eventId).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_STATEMENT_IN_TRASH');
    expect(await rows().findOneBy({ id: row.id })).toBeNull();
    await as(request(server()).post(`/statements/${row.statementId}/restore`)).expect(201);
    await rollback(eventId).expect(201);
    expect(await rows().findOneBy({ id: row.id })).not.toBeNull();
  });

  it('refuses a row whose statement goes to the trash while the rollback runs', async () => {
    const row = await book('ACME Store - Race');
    const eventId = await deleteRow(row.id);
    // The trash write holds the statement until it commits, mid-rollback.
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [
        row.statementId,
      ]);
      const pending = rollback(eventId).then(response => response);
      await new Promise(resolve => setTimeout(resolve, 1500));
      await runner.commitTransaction();

      const refused = await pending;

      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_STATEMENT_IN_TRASH');
      expect(await rows().findOneBy({ id: row.id })).toBeNull();
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });

  it('refuses a row whose statement was deleted for good, in words', async () => {
    const row = await book('ACME Store - Purged');
    const eventId = await deleteRow(row.id);
    await dataSource.query('DELETE FROM statements WHERE id = $1', [row.statementId]);

    const refused = await rollback(eventId).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_STATEMENT_GONE');
    expect(await rows().findOneBy({ id: row.id })).toBeNull();
  });

  it("tells an admin a settings entry can't be rolled back here, as it tells the owner", async () => {
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ timeZone: 'Asia/Tokyo' })
      .expect(200);
    const changed = await latest(
      `workspace_id = '${owner.workspaceId}' AND entity_type = 'workspace' AND action = 'update'`,
    );

    const refused = await rollback(changed, admin).expect(400);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_NOT_HERE');
  });

  it('leaves adopting a tax jurisdiction out of rollback: Tax settings undoes it', async () => {
    await as(request(server()).put('/tax/settings/jurisdiction')).send({ code: 'DE' }).expect(200);
    const adopted = await latest(
      `workspace_id = '${owner.workspaceId}' AND entity_type = 'workspace' AND action = 'update'
         AND diff -> 'after' ? 'taxJurisdiction'`,
    );

    const [entry] = await dataSource.query('SELECT is_undoable FROM audit_events WHERE id = $1', [
      adopted,
    ]);
    expect(entry.is_undoable).toBe(false);
    await rollback(adopted).expect(400);
  });
});
