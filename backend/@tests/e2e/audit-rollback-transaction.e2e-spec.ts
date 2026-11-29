vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Undo in the activity log puts back what that one edit changed, like the
 * row's own History, and nothing the row went through since: a split, a
 * corrected amount. An edit whose fields have moved on is refused.
 */
describe('Activity log undo of a transaction edit (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `tx-rollback-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categories: Array<{ id: string }>;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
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
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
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

  it('refuses an amount edit: the amount has no way back from a snapshot', async () => {
    const rowId = await newRow();
    await edit(rowId, { debit: 120 });
    const [corrected] = await edits(rowId);

    await rollback(corrected).expect(409);

    expect(Number((await rows().findOneByOrFail({ id: rowId })).amount)).toBe(120);
  });
});
