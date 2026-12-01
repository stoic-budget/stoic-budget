vi.mock('franc', () => ({
  franc: () => 'und',
}));

import type { INestApplication } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource, type QueryRunner } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/**
 * A saved edit that changes what the tax depends on is assessed inside the
 * save's own transaction, on its connection. Asking the pool for a second one
 * there let ten concurrent edits hold all ten connections and wait for good.
 */
describe('Tax of an edited row on a busy pool (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `tax-pool-${Date.now()}@example.com`;
  let workspaceId: string;
  let categoryIds: string[];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    ({ workspaceId } = await registerAccount(app, email, 'Member One'));
    categoryIds = (
      await dataSource.query(
        `SELECT id FROM categories WHERE workspace_id = $1 AND type = 'expense' ORDER BY name LIMIT 2`,
        [workspaceId],
      )
    ).map((row: { id: string }) => row.id);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('saves a recategorised row with one connection left in the pool', async () => {
    const rows = dataSource.getRepository(Transaction);
    const { id } = await rows.save(
      rows.create({
        workspaceId,
        transactionDate: new Date('2026-05-10'),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'ACME Store - Wireless Buds',
        debit: 100,
        amount: 100,
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        categoryId: categoryIds[0],
      }),
    );
    // Wait for the insert's own assessment, which runs after its commit.
    await new Promise(resolve => setTimeout(resolve, 500));

    const poolSize: number =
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
        row.categoryId = categoryIds[1];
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
    expect(stored.categoryId).toBe(categoryIds[1]);
  });
});
