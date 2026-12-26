import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  Transaction,
  TransactionCategorySource,
  TransactionType,
} from '../../src/entities/transaction.entity';
import { AuditService } from '../../src/modules/audit/audit.service';
import { StorageTrashScheduler } from '../../src/modules/storage/storage-trash.scheduler';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A repayment linked to an expense takes the expense's category. Whichever way
 * the expense goes (undo of a delete that took both, links older than the audit
 * retention, a document purged from the trash, an import undone), the repayment
 * left without it goes back to the category the link replaced (#1849).
 */
describe('Repayment put back when its expense goes (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let auditService: AuditService;
  let scheduler: StorageTrashScheduler;
  const stamp = Date.now();
  const email = `repay-back-owner-${stamp}@example.com`;
  let owner: E2eAccount;
  let dining: string;
  let otherIncome: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const reload = (id: string) => dataSource.getRepository(Transaction).findOneByOrFail({ id });

  async function bookExpense(
    amount: string,
    merchant: string,
    date: string,
    currency = 'KZT',
  ): Promise<string> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', currency)
      .field('merchant', merchant)
      .field('categoryId', dining)
      .field('date', date)
      .expect(201);
    const listed = await as(
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id as string;
  }

  /** An incoming payment under Other income, linked to `expense`: it takes Dining. */
  async function linkedRepayment(
    expense: string,
    amount: number,
    date: string,
    currency?: string,
  ): Promise<string> {
    const id = await bookExpense(String(amount), 'Member One', date, currency);
    await dataSource.getRepository(Transaction).update(id, {
      transactionType: TransactionType.INCOME,
      credit: amount,
      debit: null,
      categoryId: otherIncome,
      categorySource: TransactionCategorySource.MANUAL,
    });
    await as(request(server()).post(`/transactions/${id}/link-reimbursement`))
      .send({ expenseId: expense })
      .expect(200);
    expect(await reload(id)).toMatchObject({ categoryId: dining, reimbursementOfId: expense });
    return id;
  }

  async function deleteEventOf(id: string): Promise<string> {
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'`,
      [id],
    );
    return event.id;
  }

  async function lockOnReturn(id: string): Promise<void> {
    await dataSource.getRepository(Transaction).update(id, { taxLocked: true, taxAmount: 0 });
  }

  /** A trashed document past its days in the trash: the nightly purge takes it. */
  async function expireInTrash(statementId: string): Promise<void> {
    await dataSource.query(
      `UPDATE statements SET deleted_at = now() - interval '400 days' WHERE id = $1`,
      [statementId],
    );
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    auditService = moduleFixture.get(AuditService);
    scheduler = moduleFixture.get(StorageTrashScheduler);
    owner = await registerAccount(app, email, 'Member One');
    dining = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0].id;
    otherIncome = (await as(request(server()).get('/categories?type=income')).expect(200)).body[0]
      .id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('puts a repayment back when only its delete is undone, and files it again with the expense', async () => {
    const dinner = await bookExpense('100', 'ACME Store', '2026-09-01');
    const repayment = await linkedRepayment(dinner, 40, '2026-09-02');
    await as(request(server()).post('/transactions/bulk-delete'))
      .send({ ids: [dinner, repayment] })
      .expect(200);

    const alone = await auditService.rollback(
      await deleteEventOf(repayment),
      owner.userId,
      owner.workspaceId,
    );
    expect(alone.success).toBe(true);
    expect(await reload(repayment)).toMatchObject({
      categoryId: otherIncome,
      reimbursementOfId: null,
    });
    // Comes back with the expense's undo, never on its own.
    const putBacks = await dataSource.query(
      `SELECT is_undoable, actor_id FROM audit_events
        WHERE entity_id = $1 AND meta ->> 'categoryPutBackByDelete' = 'true'`,
      [repayment],
    );
    expect(putBacks).toEqual([{ is_undoable: false, actor_id: owner.userId }]);

    const both = await auditService.rollback(
      await deleteEventOf(dinner),
      owner.userId,
      owner.workspaceId,
    );
    expect(both.success).toBe(true);
    expect(await reload(repayment)).toMatchObject({ categoryId: dining, reimbursementOfId: dinner });
  });

  it('keeps the entry of a link older than the audit retention, so deleting the expense still puts it back', async () => {
    const dinner = await bookExpense('90', 'ACME Store', '2026-09-03');
    const kept = await linkedRepayment(dinner, 30, '2026-09-04');
    const unlinked = await linkedRepayment(dinner, 20, '2026-09-05');
    await as(request(server()).post(`/transactions/${unlinked}/unlink-reimbursement`)).expect(200);
    await dataSource.query(
      `UPDATE audit_events SET created_at = now() - interval '400 days'
        WHERE entity_id = ANY($1::uuid[])`,
      [[kept, unlinked]],
    );

    await auditService.cleanupOldAuditEvents();
    const left = await dataSource.query(
      `SELECT entity_id, meta ->> 'categorySetByReimbursement' AS link FROM audit_events
        WHERE entity_id = ANY($1::uuid[])`,
      [[kept, unlinked]],
    );
    // The link that stands keeps its entry; an answered one expires like the rest.
    expect(left).toEqual([{ entity_id: kept, link: 'true' }]);

    await as(request(server()).delete(`/transactions/${dinner}`)).expect(204);
    expect(await reload(kept)).toMatchObject({ categoryId: otherIncome, reimbursementOfId: null });
  });

  it('puts a repayment back when the document of its expense is purged from the trash', async () => {
    const dinner = await bookExpense('80', 'ACME Store', '2026-09-06');
    const repayment = await linkedRepayment(dinner, 30, '2026-09-07');
    const { statementId } = await reload(dinner);

    await as(request(server()).delete(`/statements/${statementId}`)).expect(204);
    await as(request(server()).delete(`/statements/${statementId}?permanent=true`)).expect(204);
    expect(await reload(repayment)).toMatchObject({
      categoryId: otherIncome,
      reimbursementOfId: null,
    });
    const [entry] = await dataSource.query(
      `SELECT actor_id FROM audit_events
        WHERE entity_id = $1 AND meta ->> 'categoryPutBackByDelete' = 'true'`,
      [repayment],
    );
    expect(entry).toEqual({ actor_id: owner.userId });
  });

  it('puts back a whole repayment, unpaired, when the document of its expense is purged', async () => {
    const dinner = await bookExpense('70', 'ACME Store', '2026-09-12');
    const repayment = await linkedRepayment(dinner, 70, '2026-09-13');
    expect((await reload(repayment)).transferPairId).not.toBeNull();
    const { statementId } = await reload(dinner);

    await as(request(server()).delete(`/statements/${statementId}`)).expect(204);
    await as(request(server()).delete(`/statements/${statementId}?permanent=true`)).expect(204);
    // Unpaired (the database releases the other leg), it counts as the income it is.
    expect(await reload(repayment)).toMatchObject({
      categoryId: otherIncome,
      reimbursementOfId: null,
      transferPairId: null,
      transferPairKind: null,
    });
  });

  it('refuses to purge the document while a repayment of its expense is on a filed tax return', async () => {
    const dinner = await bookExpense('60', 'ACME Store', '2026-09-08');
    const repayment = await linkedRepayment(dinner, 60, '2026-09-09');
    await dataSource
      .getRepository(Transaction)
      .update(repayment, { taxLocked: true, taxAmount: 0 });
    const { statementId } = await reload(dinner);

    const refused = await as(
      request(server()).delete(`/statements/${statementId}?permanent=true`),
    ).expect(409);
    expect(refused.body.error.code).toBe('TAX_LOCKED');
    expect(await reload(dinner)).toBeTruthy();
    expect(await reload(repayment)).toMatchObject({ categoryId: dining, reimbursementOfId: dinner });
  });

  it('puts a repayment back when the import of its expense is undone', async () => {
    const imported = await as(request(server()).post('/entity-imports'))
      .send({
        target: 'transactions',
        mapping: { date: 0, merchant: 1, amount: 2 },
        headers: ['When', 'Who', 'Sum'],
        rows: [['2026-09-10', 'ACME Store - Wireless Buds', '-50']],
        fileName: 'export.csv',
        options: { currency: 'KZT', categorize: false },
      })
      .expect(201);
    const [expense] = await dataSource.query(
      'SELECT id FROM transactions WHERE workspace_id = $1 AND statement_id = $2',
      [owner.workspaceId, imported.body.createdIds[0]],
    );
    await dataSource.getRepository(Transaction).update(expense.id, { categoryId: dining });
    const repayment = await linkedRepayment(expense.id, 50, '2026-09-11');

    await as(request(server()).delete(`/entity-imports/${imported.body.batchId}`)).expect(200);
    expect(await reload(repayment)).toMatchObject({
      categoryId: otherIncome,
      reimbursementOfId: null,
    });
  });

  it('lets an answered link entry expire, so a later Unlink keeps a category picked by hand', async () => {
    const dinner = await bookExpense('90', 'ACME Store', '2026-09-14');
    const repayment = await linkedRepayment(dinner, 30, '2026-09-15');
    await as(request(server()).post(`/transactions/${repayment}/unlink-reimbursement`)).expect(200);
    // Filed under Dining by hand, then linked again: no new link entry.
    await dataSource
      .getRepository(Transaction)
      .update(repayment, { categoryId: dining, categorySource: TransactionCategorySource.MANUAL });
    await as(request(server()).post(`/transactions/${repayment}/link-reimbursement`))
      .send({ expenseId: dinner })
      .expect(200);
    await dataSource.query(
      `UPDATE audit_events SET created_at = created_at - interval '400 days' WHERE entity_id = $1`,
      [repayment],
    );

    await auditService.cleanupOldAuditEvents();
    await as(request(server()).post(`/transactions/${repayment}/unlink-reimbursement`)).expect(200);
    expect((await reload(repayment)).categoryId).toBe(dining);
  });

  it('refuses to trash the document while a repayment of its expense is on a filed tax return', async () => {
    const dinner = await bookExpense('61', 'ACME Store', '2026-09-16');
    const repayment = await linkedRepayment(dinner, 21, '2026-09-17');
    await lockOnReturn(repayment);
    const { statementId } = await reload(dinner);

    const refused = await as(request(server()).delete(`/statements/${statementId}`)).expect(409);
    expect(refused.body.error.code).toBe('TAX_LOCKED');
    const [statement] = await dataSource.query('SELECT deleted_at FROM statements WHERE id = $1', [
      statementId,
    ]);
    expect(statement.deleted_at).toBeNull();
    const bulk = await as(request(server()).post('/storage/files/bulk/delete')).send({
      statementIds: [statementId],
    });
    expect(bulk.status).toBe(409);
    expect(bulk.body.error.code).toBe('TAX_LOCKED');
  });

  it('empties none of the trash when a repayment of one document is on a filed tax return', async () => {
    const plain = await bookExpense('11', 'ACME Store', '2026-09-18');
    const dinner = await bookExpense('60', 'ACME Store', '2026-09-19');
    const repayment = await linkedRepayment(dinner, 20, '2026-09-20');
    const ids = [(await reload(plain)).statementId, (await reload(dinner)).statementId] as string[];
    for (const id of ids) {
      await as(request(server()).delete(`/statements/${id}`)).expect(204);
    }
    // The return was filed while the document sat in the trash.
    await lockOnReturn(repayment);

    for (const order of [ids, [...ids].reverse()]) {
      const res = await as(request(server()).post('/storage/files/bulk/trash/delete')).send({
        statementIds: order,
      });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TAX_LOCKED');
    }
    const left = await dataSource.query('SELECT id FROM statements WHERE id = ANY($1::uuid[])', [
      ids,
    ]);
    expect(left).toHaveLength(2);
  });

  it('records a put-back by the nightly purge as done by the system', async () => {
    const dinner = await bookExpense('62', 'ACME Store', '2026-09-21');
    const repayment = await linkedRepayment(dinner, 22, '2026-09-22');
    const { statementId } = await reload(dinner);
    await as(request(server()).delete(`/statements/${statementId}`)).expect(204);
    await expireInTrash(statementId as string);

    await scheduler.purgeExpiredTrash();
    expect(await reload(repayment)).toMatchObject({ categoryId: otherIncome, reimbursementOfId: null });
    const entries = await dataSource.query(
      `SELECT actor_type, actor_id FROM audit_events
        WHERE entity_id = $1 AND meta ->> 'categoryPutBackByDelete' = 'true'`,
      [repayment],
    );
    expect(entries).toEqual([{ actor_type: 'system', actor_id: null }]);
  });

  it('purges without a deadlock while a delete holds the repayment and then takes the copies lock', async () => {
    const dinner = await bookExpense('63', 'ACME Store', '2026-09-23');
    const repayment = await linkedRepayment(dinner, 23, '2026-09-24');
    const { statementId } = await reload(dinner);
    await as(request(server()).delete(`/statements/${statementId}`)).expect(204);

    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    // As a row delete does: the rows first (lockDeleteClosure)...
    await runner.query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [repayment]);
    const purge = as(request(server()).delete(`/statements/${statementId}?permanent=true`)).then(
      res => res,
    );
    for (let tries = 0; tries < 100; tries++) {
      const waiting = await dataSource.query(
        `SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE OF t%'`,
      );
      if (waiting.length > 0) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    let delete_ = 'ok';
    try {
      // ...then the copies lock (deletePromotingCopies), which the waiting purge must not hold.
      await runner.query(`SELECT pg_advisory_xact_lock(hashtext('copies:' || $1))`, [
        owner.workspaceId,
      ]);
      await runner.rollbackTransaction();
    } catch (error) {
      delete_ = (error as { code?: string }).code ?? String(error);
      await runner.rollbackTransaction().catch(() => undefined);
    }
    await runner.release();
    const res = await purge;
    expect(delete_).toBe('ok');
    expect(res.status).toBe(204);
    expect((await reload(repayment)).categoryId).toBe(otherIncome);
  });

  /**
   * A custom table of one ACME Store row converted to a statement: the address that
   * converts it again, and its expense under Dining. Each table its own amount, so no
   * row repeats another table's. `addRow` puts another row in the table.
   */
  async function convertedTable(
    name: string,
    amount: number,
  ): Promise<{ convert: string; expense: string; addRow: (amount: number) => Promise<void> }> {
    const tableId = (await as(request(server()).post('/custom-tables')).send({ name }).expect(201))
      .body.id;
    const keys: Record<string, string> = {};
    for (const [title, type] of [
      ['Date', 'date'],
      ['Amount', 'number'],
      ['Vendor', 'text'],
    ]) {
      keys[title] = (
        await as(request(server()).post(`/custom-tables/${tableId}/columns`)).send({ title, type })
      ).body.key;
    }
    const addRow = async (rowAmount: number) => {
      await as(request(server()).post(`/custom-tables/${tableId}/rows`))
        .send({
          data: { [keys.Date]: '2026-10-01', [keys.Amount]: rowAmount, [keys.Vendor]: 'ACME Store' },
        })
        .expect(201);
    };
    await addRow(amount);
    const convert = `/custom-tables/${tableId}/convert-to-statement`;
    const { statementId } = (await as(request(server()).post(convert)).expect(201)).body;
    const [{ id: expense }] = await dataSource.query(
      'SELECT id FROM transactions WHERE workspace_id = $1 AND statement_id = $2',
      [owner.workspaceId, statementId],
    );
    await dataSource.getRepository(Transaction).update(expense, { categoryId: dining });
    return { convert, expense, addRow };
  }

  it('puts a repayment back when the table its expense came from is converted again (#1945)', async () => {
    const { convert, expense } = await convertedTable('Shop costs', 70);
    const repayment = await linkedRepayment(expense, 70, '2026-10-02');

    await as(request(server()).post(convert)).expect(201);
    await expect(
      dataSource.getRepository(Transaction).findOneBy({ id: expense }),
    ).resolves.toBeNull();
    expect(await reload(repayment)).toMatchObject({
      categoryId: otherIncome,
      reimbursementOfId: null,
    });
    const entries = await dataSource.query(
      `SELECT actor_id FROM audit_events
        WHERE entity_id = $1 AND meta ->> 'categoryPutBackByDelete' = 'true'`,
      [repayment],
    );
    expect(entries).toEqual([{ actor_id: owner.userId }]);
  });

  it('puts back a whole repayment, unpaired, when the table its expense came from is converted again', async () => {
    const { convert, expense } = await convertedTable('Shop costs paid back', 55);
    const { currency } = await reload(expense);
    const repayment = await linkedRepayment(expense, 55, '2026-10-04', currency);
    expect((await reload(repayment)).transferPairId).not.toBeNull();

    await as(request(server()).post(convert)).expect(201);
    expect(await reload(repayment)).toMatchObject({
      categoryId: otherIncome,
      reimbursementOfId: null,
      transferPairId: null,
      transferPairKind: null,
    });
  });

  it('keeps the old rows and their repayments when writing the new rows fails', async () => {
    const { convert, expense, addRow } = await convertedTable('Shop costs mistyped', 85);
    const repayment = await linkedRepayment(expense, 35, '2026-10-05');
    const { statementId } = await reload(expense);
    const before = await dataSource.query('SELECT * FROM statements WHERE id = $1', [statementId]);
    // A document number typed into Amount: more than the money columns hold.
    await addRow(49_123_456_789_012);

    await as(request(server()).post(convert)).expect(400);
    expect(await reload(expense)).toMatchObject({ statementId });
    expect(await reload(repayment)).toMatchObject({ categoryId: dining, reimbursementOfId: expense });
    expect(await dataSource.query('SELECT * FROM statements WHERE id = $1', [statementId])).toEqual(
      before,
    );
  });

  it('refuses to convert a table again while a repayment of its expense is on a filed tax return', async () => {
    const { convert, expense } = await convertedTable('Shop costs on a return', 45);
    const repayment = await linkedRepayment(expense, 30, '2026-10-03');
    await lockOnReturn(repayment);
    const { statementId } = await reload(expense);
    const before = await dataSource.query('SELECT * FROM statements WHERE id = $1', [statementId]);

    const refused = await as(request(server()).post(convert)).expect(409);
    expect(refused.body.error.code).toBe('TAX_LOCKED');
    expect(await reload(expense)).toMatchObject({ statementId });
    expect(await reload(repayment)).toMatchObject({ categoryId: dining, reimbursementOfId: expense });
    expect(await dataSource.query('SELECT * FROM statements WHERE id = $1', [statementId])).toEqual(
      before,
    );
  });
});
