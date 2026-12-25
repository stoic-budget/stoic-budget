import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

/**
 * Two rows of one statement split at the same moment both go through, and the
 * statement's stored total and row count come out exact. A split locks its row,
 * then the statement, before it inserts a part: taken after the inserts, the
 * statement lock for the recount deadlocked one of the two (#1722).
 */
describe('Concurrent splits in one statement (e2e)', () => {
  const email = `split-concurrency-${Date.now()}@example.com`;
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;
  let workspaceId: string;
  let office: string;
  let shopping: string;

  const call = (method: 'get' | 'post' | 'patch', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${token}`)
      .set('x-workspace-id', workspaceId);

  beforeAll(async () => {
    stubRateProviders();
    const moduleRef: TestingModule = await (
      await e2eTestingModule({ imports: [AppModule] })
    ).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
    dataSource = app.get(DataSource);
    const owner = await registerAccount(app, email, 'Member One');
    token = owner.token;
    workspaceId = owner.workspaceId;
    await call('patch', `/workspaces/${workspaceId}`).send({ currency: 'USD' }).expect(200);
    office = (await call('post', '/categories').send({ name: 'Office example', type: 'expense' }))
      .body.id;
    shopping = (
      await call('post', '/categories').send({ name: 'Shopping example', type: 'expense' })
    ).body.id;
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('splits two rows of one statement at once, each time, with exact totals', async () => {
    const first = 60;
    const second = 30;
    for (let round = 0; round < 5; round++) {
      const created = await call('post', '/statements/manual-expense')
        .field('amount', String(first))
        .field('currency', 'USD')
        .field('merchant', `ACME Gadgets ${round}`)
        .field('categoryId', office)
        .field('date', '2026-03-10')
        .expect(201);
      const statementId: string = created.body.id;
      const [{ id: firstRow }] = await dataSource.query(
        'SELECT id FROM transactions WHERE workspace_id = $1 AND statement_id = $2',
        [workspaceId, statementId],
      );
      const [{ id: secondRow }] = await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            statement_id, amount, debit, currency, is_verified, category_id)
         VALUES ('2026-03-11', 'ACME Store', 'Wireless Buds', 'expense', $1, $2, $3, $3, 'USD', true, $4)
         RETURNING id`,
        [workspaceId, statementId, second, office],
      );
      const parts = (a: number, b: number) => ({
        parts: [
          { amount: a, categoryId: office },
          { amount: b, categoryId: shopping },
        ],
      });

      const answers = await Promise.all([
        call('post', `/transactions/${firstRow}/split`).send(parts(40, 20)),
        call('post', `/transactions/${secondRow}/split`).send(parts(10, 20)),
      ]);

      expect(answers.map(answer => answer.status)).toEqual([200, 200]);
      const [stored] = await dataSource.query(
        'SELECT total_debit, total_transactions FROM statements WHERE workspace_id = $1 AND id = $2',
        [workspaceId, statementId],
      );
      expect({ debit: Number(stored.total_debit), rows: stored.total_transactions }).toEqual({
        debit: first + second,
        rows: 4,
      });
    }
  });
});
