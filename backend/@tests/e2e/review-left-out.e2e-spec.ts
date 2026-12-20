import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { OperationalAnalyzer } from '../../src/modules/insights/analyzers/operational.analyzer';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** The banner's "waiting in Review" item names what those rows would add, per currency. */
describe('Rows waiting in Review, left out of the figures (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let analyzer: OperationalAnalyzer;
  const email = `review-left-out-${Date.now()}@example.com`;
  let owner: E2eAccount;

  async function waiting(
    type: 'income' | 'expense',
    amount: number,
    currency: string,
    extra: { private?: boolean; pending?: boolean; verified?: boolean; excluded?: boolean } = {},
  ): Promise<void> {
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, credit, debit, currency, is_verified, is_pending, is_private, excluded_from_budgets)
       VALUES ('2026-12-03', 'Example Client', 'Retainer', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        type,
        owner.workspaceId,
        amount,
        type === 'income' ? amount : null,
        type === 'expense' ? amount : null,
        currency,
        extra.verified ?? false,
        extra.pending ?? false,
        extra.private ?? false,
        extra.excluded ?? false,
      ],
    );
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    analyzer = moduleFixture.get(OperationalAnalyzer, { strict: false });
    owner = await registerAccount(app, email, 'Review Left Out');
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('names income and spending per currency, and only for rows still waiting', async () => {
    await waiting('income', 2400, 'USD');
    await waiting('income', 1800, 'CAD');
    await waiting('expense', 35.5, 'CAD');
    // Not waiting for a person, or not for everyone to see.
    await waiting('income', 999, 'USD', { verified: true });
    await waiting('income', 999, 'USD', { pending: true });
    await waiting('income', 999, 'USD', { private: true });
    // Left out of budgets: confirming it moves no figure, so it is not "left out" either.
    await waiting('expense', 999, 'USD', { excluded: true });

    const candidates = await analyzer.analyze({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
    });
    const unapproved = candidates.find(item => item.type === 'operational.unapproved_count');

    expect(unapproved && 'data' in unapproved && unapproved.data).toMatchObject({
      leftOut: [
        { currency: 'CAD', income: 1800, spending: 35.5 },
        { currency: 'USD', income: 2400, spending: 0 },
      ],
    });
  });
});
