vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, type QueryRunner } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { TaxSource, Transaction, TransactionType } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A saved edit that changes what the tax depends on is assessed inside the
 * save's own transaction, on its connection. Asking the pool for a second one
 * there let ten concurrent edits hold all ten connections and wait for good.
 */
describe('Tax of an edited row on a busy pool (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const plainEmail = `tax-pool-plain-${stamp}@example.com`;
  const vatEmail = `tax-pool-vat-${stamp}@example.com`;
  let plain: E2eAccount;
  let vat: E2eAccount;

  const as = (req: request.Test, account: E2eAccount) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();

  async function expenseCategories(workspaceId: string): Promise<string[]> {
    const rows: Array<{ id: string }> = await dataSource.query(
      `SELECT id FROM categories WHERE workspace_id = $1 AND type = 'expense'
         AND parent_id IS NULL AND name IN ('Equipment', 'Office supplies') ORDER BY name`,
      [workspaceId],
    );
    return rows.map(row => row.id);
  }

  /** Saves the row in another category while all but one pool connection are held. */
  async function recategoriseOnBusyPool(workspaceId: string): Promise<Transaction> {
    const [first, second] = await expenseCategories(workspaceId);
    const rows = dataSource.getRepository(Transaction);
    const { id } = await rows.save(
      rows.create({
        workspaceId,
        transactionDate: new Date('2026-05-10'),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'ACME Store - Wireless Buds',
        debit: 119,
        amount: 119,
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        categoryId: first,
      }),
    );
    // The insert's own assessment runs after its commit, on the pool.
    await new Promise(resolve => setTimeout(resolve, 500));

    const poolSize =
      (dataSource.driver as unknown as { master: { options: { max?: number } } }).master.options
        .max ?? 10;
    const held: QueryRunner[] = [];
    try {
      for (let index = 0; index < poolSize - 1; index += 1) {
        const runner = dataSource.createQueryRunner();
        await runner.connect();
        held.push(runner);
      }
      const saved = dataSource.transaction(async manager => {
        const row = await manager.findOneByOrFail(Transaction, { id, workspaceId });
        row.categoryId = second;
        await manager.save(row);
        return 'saved';
      });
      const outcome = await Promise.race([
        saved,
        new Promise(resolve => setTimeout(() => resolve('stuck'), 5_000)),
      ]);
      expect(outcome).toBe('saved');
    } finally {
      await Promise.all(held.map(runner => runner.release()));
    }
    const stored = await rows.findOneByOrFail({ id, workspaceId });
    expect(stored.categoryId).toBe(second);
    return stored;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    plain = await registerAccount(app, plainEmail, 'Member One');
    vat = await registerAccount(app, vatEmail, 'Member Two');
    await as(request(server()).patch(`/workspaces/${vat.workspaceId}`), vat)
      .send({ currency: 'EUR' })
      .expect(200);
    await as(request(server()).put('/tax/settings/jurisdiction'), vat)
      .send({ code: 'DE', effectiveFrom: '2025-01-01' })
      .expect(200);
    await as(request(server()).put('/tax/settings/vat-status'), vat)
      .send({ status: 'registered' })
      .expect(200);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, plainEmail);
      await deleteUserByEmail(dataSource, vatEmail);
    }
    await app.close();
  });

  it('saves a recategorised row with one connection left in the pool', async () => {
    const stored = await recategoriseOnBusyPool(plain.workspaceId);

    // No jurisdiction and no rates set up yet: nothing to assess.
    expect(stored.taxSource).toBeNull();
  });

  it('assesses it at the default rate on that one connection once German VAT is set up', async () => {
    const stored = await recategoriseOnBusyPool(vat.workspaceId);

    // Every lookup on the way to the default rate ran on the save's connection.
    expect(stored.taxSource).toBe(TaxSource.DEFAULT);
    expect(Number(stored.taxAmount)).toBeCloseTo(19, 2);
  });
});
