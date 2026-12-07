vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { UNDO_LOCK_WAIT_MS } from '../../src/modules/transactions/helpers/row-undo-lock';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Undo in the activity log puts back what that one edit changed, like the
 * row's own History, and nothing the row went through since: a split, a
 * corrected amount. An edit whose fields have moved on is refused, and so is
 * one it could put back only in part. It is an edit like any other: the same
 * checks, one entry in the row's History.
 */
describe('Activity log undo of a transaction edit (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `tx-rollback-${stamp}@example.com`;
  const partnerEmail = `tx-rollback-partner-${stamp}@example.com`;
  let owner: E2eAccount;
  let partner: E2eAccount;
  let partnerMemberId: string;
  let categories: Array<{ id: string }>;

  const as = (req: request.Test, account = owner) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const rows = () => dataSource.getRepository(Transaction);
  const amount = 100;

  async function newRow(): Promise<string> {
    const row = await rows().save(
      rows().create({
        workspaceId: owner.workspaceId,
        transactionDate: new Date('2026-05-10'),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'ACME Store - Wireless Buds',
        debit: amount,
        amount,
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        categoryId: categories[0].id,
      }),
    );
    return row.id;
  }
  const edit = (rowId: string, body: Record<string, unknown>) =>
    as(request(server()).put(`/transactions/${rowId}`)).send(body).expect(200);
  /** The row's plain edits, oldest first. */
  const edits = async (rowId: string): Promise<string[]> =>
    (
      await dataSource.query(
        `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'update'
           AND (meta->>'operation') IS NULL ORDER BY created_at`,
        [rowId],
      )
    ).map((row: { id: string }) => row.id);
  const rollback = (eventId: string) =>
    as(request(server()).post(`/audit-events/${eventId}/rollback`));

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, email, 'Member One');
    // Undo from the activity log is for admins.
    await dataSource.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [owner.userId]);
    categories = (await as(request(server()).get('/categories?type=expense')).expect(200)).body;

    partner = await registerAccount(app, partnerEmail, 'Member Two');
    const invite = await as(request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
      .send({ email: partner.email, role: 'member', permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    const [member] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, partner.userId],
    );
    partnerMemberId = member.id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
      await deleteUserByEmail(dataSource, partnerEmail);
    }
    await app.close();
  });

  it('puts the category back and leaves a later split whole', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    const [recategorised] = await edits(rowId);
    await as(request(server()).post(`/transactions/${rowId}/split`))
      .send({ parts: [{ amount: 60 }, { amount: 40 }] })
      .expect(200);

    await rollback(recategorised).expect(201);

    const row = await rows().findOneByOrFail({ id: rowId });
    expect(row.categoryId).toBe(categories[0].id);
    expect(row.splitGroupId).not.toBeNull();
    const parts = await rows().findBy({ splitGroupId: row.splitGroupId as string });
    expect(parts.reduce((sum, part) => sum + Number(part.amount), 0)).toBe(amount);
  });

  it('keeps an amount corrected after the edit', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    const [recategorised] = await edits(rowId);
    await edit(rowId, { debit: 120 });

    await rollback(recategorised).expect(201);

    const row = await rows().findOneByOrFail({ id: rowId });
    expect(row.categoryId).toBe(categories[0].id);
    expect(Number(row.amount)).toBe(120);
  });

  it('refuses an edit whose field has moved on since', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    await edit(rowId, { categoryId: categories[2].id });
    const [first] = await edits(rowId);

    await rollback(first).expect(409);

    expect((await rows().findOneByOrFail({ id: rowId })).categoryId).toBe(categories[2].id);
  });

  it('meets the checks of a hand edit: a row in a filed return keeps its category', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    const [recategorised] = await edits(rowId);
    // A filed return has assessed the tax, so the row carries a figure.
    await dataSource.query(
      'UPDATE transactions SET tax_locked = true, tax_amount = 0 WHERE id = $1',
      [rowId],
    );

    const refused = await rollback(recategorised).expect(400);

    expect(refused.body.error.code).toBe('TRANSACTION_TAX_LOCKED_FIELDS');
    expect((await rows().findOneByOrFail({ id: rowId })).categoryId).toBe(categories[1].id);
  });

  it('puts back the descriptive fields an edit changed along with the category', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id, documentNumber: 'INV-0001' });
    await edit(rowId, { article: 'Example article' });
    const [mixed, articleOnly] = await edits(rowId);

    await rollback(mixed).expect(201);
    await rollback(articleOnly).expect(201);

    const row = await rows().findOneByOrFail({ id: rowId });
    expect(row.categoryId).toBe(categories[0].id);
    expect(row.documentNumber).toBeNull();
    expect(row.article).toBeNull();
  });

  it('refuses rather than undoing part of an edit that also moved money', async () => {
    const rowId = await newRow();
    await edit(rowId, { documentNumber: 'INV-0002', debit: 120 });
    const [mixed] = await edits(rowId);

    await rollback(mixed).expect(409);

    const row = await rows().findOneByOrFail({ id: rowId });
    expect(row.documentNumber).toBe('INV-0002');
    expect(Number(row.amount)).toBe(120);
  });

  it('refuses once the field was changed outside the trail', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    const [recategorised] = await edits(rowId);
    await dataSource.query('UPDATE transactions SET category_id = $2 WHERE id = $1', [
      rowId,
      categories[2].id,
    ]);

    await rollback(recategorised).expect(409);

    expect((await rows().findOneByOrFail({ id: rowId })).categoryId).toBe(categories[2].id);
  });

  it('undoes one edit once, even when asked twice at the same moment', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    await edit(rowId, { comments: 'Member One paid' });
    const [recategorised] = await edits(rowId);
    // Unserialised, both would read the row before either wrote and both "succeed".
    const statuses = await Promise.all([
      rollback(recategorised).then(res => res.status),
      rollback(recategorised).then(res => res.status),
    ]);

    expect(statuses.sort()).toEqual([201, 409]);
    const undos: Array<{ count: string }> = await dataSource.query(
      `SELECT count(*) FROM audit_events WHERE entity_id = $1 AND action = 'update'`,
      [rowId],
    );
    // The two edits and one undo, written as an edit.
    expect(Number(undos[0].count)).toBe(3);
  });

  it('lets ten undos of different rows run at once without starving the pool', async () => {
    const edited = await Promise.all(
      Array.from({ length: 10 }, async () => {
        const rowId = await newRow();
        await edit(rowId, { categoryId: categories[1].id });
        return rowId;
      }),
    );
    const events = await Promise.all(edited.map(async rowId => (await edits(rowId))[0]));

    const statuses = await Promise.all(events.map(id => rollback(id).then(res => res.status)));

    expect(statuses).toEqual(Array(10).fill(201));
  });

  it('undoes one edit once when the row History and the activity log both try', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    const [recategorised] = await edits(rowId);

    const statuses = await Promise.all([
      rollback(recategorised).then(res => res.status),
      as(request(server()).post(`/transactions/${rowId}/history/${recategorised}/undo`)).then(
        res => res.status,
      ),
    ]);

    expect(statuses.sort()).toEqual([201, 409]);
    expect((await rows().findOneByOrFail({ id: rowId })).categoryId).toBe(categories[0].id);
  });

  it('asks to try again when the row is locked elsewhere, and other rows go on', async () => {
    const [heldRow, freeRow] = [await newRow(), await newRow()];
    await edit(heldRow, { categoryId: categories[1].id });
    await edit(freeRow, { categoryId: categories[1].id });
    const [[heldEdit], [freeEdit]] = [await edits(heldRow), await edits(freeRow)];
    // Another instance in the middle of an undo of the same row.
    const elsewhere = dataSource.createQueryRunner();
    await elsewhere.connect();
    const key = [`transaction-undo:${heldRow}`];
    await elsewhere.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', key);
    try {
      const started = Date.now();
      const refused = await rollback(heldEdit).expect(409);
      expect(refused.body.error.code).toBe('REQUEST_IN_PROGRESS');
      expect(Date.now() - started).toBeLessThan(UNDO_LOCK_WAIT_MS + 5_000);

      await rollback(freeEdit).expect(201);
    } finally {
      await elsewhere.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', key);
      await elsewhere.release();
    }
    expect((await rows().findOneByOrFail({ id: heldRow })).categoryId).toBe(categories[1].id);
  });

  it("leaves another member's private row alone", async () => {
    const rowId = await newRow();
    await rows().update({ id: rowId }, { ownerMemberId: partnerMemberId });
    await edit(rowId, { comments: 'Team lunch' });
    const [commented] = await edits(rowId);
    // The owner of the row hides it: what it was is theirs from now on.
    await as(request(server()).put(`/transactions/${rowId}`), partner)
      .send({ isPrivate: true })
      .expect(200);

    // Not found, as every other write to another member's private row (private-row-writes).
    await rollback(commented).expect(404);

    const row = await rows().findOneByOrFail({ id: rowId });
    expect(row.isPrivate).toBe(true);
    expect(row.comments).toBe('Team lunch');
  });

  it('refuses once a descriptive field was changed outside the trail', async () => {
    const rowId = await newRow();
    await edit(rowId, { counterpartyBank: 'Example Bank' });
    const [named] = await edits(rowId);
    await dataSource.query('UPDATE transactions SET counterparty_bank = $2 WHERE id = $1', [
      rowId,
      'Example Bank Two',
    ]);

    await rollback(named).expect(409);

    expect((await rows().findOneByOrFail({ id: rowId })).counterpartyBank).toBe('Example Bank Two');
  });

  it('shows the undo once in the row History', async () => {
    const rowId = await newRow();
    await edit(rowId, { categoryId: categories[1].id });
    const [recategorised] = await edits(rowId);

    await rollback(recategorised).expect(201);

    const history = (
      await as(request(server()).get(`/transactions/${rowId}/history`)).expect(200)
    ).body;
    expect(history.entries.map((entry: { kind: string }) => entry.kind)).toEqual([
      'changed',
      'changed',
    ]);
  });

  it('refuses an amount edit: the amount has no way back from a snapshot', async () => {
    const rowId = await newRow();
    await edit(rowId, { debit: 120 });
    const [corrected] = await edits(rowId);

    await rollback(corrected).expect(409);

    expect(Number((await rows().findOneByOrFail({ id: rowId })).amount)).toBe(120);
  });
});
