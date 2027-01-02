import type { Mock } from 'vitest';
import * as nodeFs from 'node:fs';
import { generateTransactionFingerprint, occurrenceFingerprint } from '../../../src/common/utils/fingerprint.util';
import { PayableStatus } from '../../../src/entities/payable.entity';
import { SubscriptionFrequency } from '../../../src/entities/subscription.entity';
import { TransactionType } from '../../../src/entities/transaction.entity';
import { BudgetsTarget } from '../../../src/modules/entity-imports/targets/budgets.target';
import { InvoicesTarget } from '../../../src/modules/entity-imports/targets/invoices.target';
import { MetalsTarget } from '../../../src/modules/entity-imports/targets/metals.target';
import { PayablesTarget } from '../../../src/modules/entity-imports/targets/payables.target';
import { SubscriptionsTarget } from '../../../src/modules/entity-imports/targets/subscriptions.target';
import type { ImportContext } from '../../../src/modules/entity-imports/targets/target.types';
import { TransactionsTarget } from '../../../src/modules/entity-imports/targets/transactions.target';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

type RepoMock = {
  find: Mock;
  save: Mock;
  update: Mock;
  insert: Mock;
  create: Mock;
};

const repoMock = (found: unknown[] = []): RepoMock => {
  let counter = 0;
  return {
    find: vi.fn().mockResolvedValue(found),
    save: vi.fn(async (value: unknown) =>
      Array.isArray(value)
        ? value.map(item => ({ ...(item as object), id: `id-${++counter}` }))
        : { ...(value as object), id: `id-${++counter}` },
    ),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    insert: vi.fn().mockResolvedValue({}),
    create: vi.fn((value: unknown) => value),
  };
};

const buildContext = (
  mapping: Record<string, number>,
  repos: Record<string, RepoMock>,
): ImportContext => ({
  workspaceId: WORKSPACE_ID,
  userId: USER_ID,
  manager: {
    // Rows of statements in the trash that still hold a fingerprint: none.
    query: async () => [],
    getRepository: (entity: { name: string }) => {
      // An import with no account also looks at the workspace's accounts: none by default.
      const repo = repos[entity.name] ?? (entity.name === 'Wallet' ? repoMock() : undefined);
      if (!repo) {
        throw new Error(`No mock for ${entity.name}`);
      }
      return repo;
    },
  } as unknown as ImportContext['manager'],
  currency: 'USD',
  fileName: 'sheet.xlsx',
  categorize: false,
  walletId: null,
  period: null,
  replaces: null,
  headers: [],
  cell: (row, field) => (Number.isInteger(mapping[field]) ? String(row[mapping[field]] ?? '') : ''),
  category: vi.fn(async (name: string) => `cat-${name.toLowerCase()}`),
  created: [],
  updated: [],
});

describe('PayablesTarget', () => {
  it('creates new payables, skips ones already present and reports bad rows', async () => {
    const payables = repoMock([{ vendor: 'Landlord', amount: '1500.00', dueDate: '2026-10-01' }]);
    const ctx = buildContext({ vendor: 0, amount: 1, dueDate: 2, status: 3 }, { Payable: payables });
    const results = await new PayablesTarget().run(
      [
        ['Electric Co', '$120.50', '2026-10-15', 'unpaid'],
        ['Landlord', '1500', '2026-10-01', 'paid'],
        ['', '10', '', ''],
        ['Water', 'n/a', '', ''],
      ],
      ctx,
      false,
    );
    expect(results.map(r => r.status)).toEqual(['created', 'skipped', 'error', 'error']);
    expect(results[1].reason).toBe('duplicate');
    expect(results[2].reason).toBe('vendor');
    expect(results[3].reason).toBe('amount');
    expect(payables.save).toHaveBeenCalledTimes(1);
    const saved = payables.save.mock.calls[0][0];
    expect(saved).toMatchObject({ vendor: 'Electric Co', amount: 120.5, currency: 'USD', status: PayableStatus.TO_PAY });
    expect(ctx.created).toEqual([{ kind: 'payable', id: 'id-1' }]);
  });

  it('writes nothing in a dry run', async () => {
    const payables = repoMock();
    const ctx = buildContext({ vendor: 0, amount: 1 }, { Payable: payables });
    const results = await new PayablesTarget().run([['A', '1'], ['B', '2']], ctx, true);
    expect(results.every(r => r.status === 'created')).toBe(true);
    expect(payables.save).not.toHaveBeenCalled();
  });
  // A bill past its currency's limit (#1725): an error on its own row, in a dry run and for real.
  it.each([true, false])('refuses a row past its currency limit on its own row (dry run: %s)', async dryRun => {
    const payables = repoMock();
    const ctx = buildContext({ vendor: 0, amount: 1, currency: 2 }, { Payable: payables });
    const results = await new PayablesTarget().run(
      [
        ['Example Supplier', '100000000000', 'CLF'],
        ['Example Supplier', '99999999999.9999', 'CLF'],
      ],
      ctx,
      dryRun,
    );
    expect(results.map(r => [r.status, r.reason])).toEqual([
      ['error', 'amount_too_large'],
      ['created', undefined],
    ]);
    expect(payables.save).toHaveBeenCalledTimes(dryRun ? 0 : 1);
  });
});

describe('SubscriptionsTarget', () => {
  it('updates a known vendor and remembers the previous values', async () => {
    const subscriptions = repoMock([
      { id: 'sub-1', vendorName: 'Netflix', amount: '12.00', frequency: SubscriptionFrequency.MONTHLY, nextChargeDate: null, currency: 'USD' },
    ]);
    const ctx = buildContext({ vendorName: 0, amount: 1, frequency: 2 }, { Subscription: subscriptions });
    const results = await new SubscriptionsTarget().run(
      [
        ['netflix', '15.99', 'monthly'],
        ['Spotify', '9.99', 'yearly'],
        ['Spotify', '9.99', 'yearly'],
      ],
      ctx,
      false,
    );
    expect(results.map(r => r.status)).toEqual(['updated', 'created', 'skipped']);
    expect(subscriptions.update).toHaveBeenCalledWith('sub-1', expect.objectContaining({ amount: 15.99 }));
    expect(ctx.updated).toEqual([
      { kind: 'subscription', id: 'sub-1', before: { amount: 12, frequency: 'monthly', nextChargeDate: null, currency: 'USD' } },
    ]);
    expect(subscriptions.save.mock.calls[0][0]).toMatchObject({ vendorName: 'Spotify', frequency: SubscriptionFrequency.ANNUAL });
  });
});

describe('BudgetsTarget', () => {
  it('replaces the limit of an existing budget and creates missing ones', async () => {
    const budgets = repoMock([{ id: 'b-1', categoryId: 'cat-food', periodType: 'monthly', limitAmount: '400.00', currency: 'USD' }]);
    const ctx = buildContext({ category: 0, limit: 1, periodType: 2 }, { Budget: budgets });
    const results = await new BudgetsTarget().run(
      [
        ['Food', '500', 'monthly'],
        ['Rent', '1200', ''],
        ['Food', '500', 'monthly'],
      ],
      ctx,
      false,
    );
    expect(results.map(r => r.status)).toEqual(['updated', 'created', 'skipped']);
    // The replaced limit is kept, so rollover counts past months at 400.
    expect(budgets.update).toHaveBeenCalledWith('b-1', {
      limitAmount: 500,
      limitHistory: [{ until: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), amount: 400 }],
    });
    expect(ctx.updated[0]).toEqual({
      kind: 'budget',
      id: 'b-1',
      before: { limitAmount: 400, currency: 'USD', limitHistory: [] },
    });
    expect(budgets.save.mock.calls[0][0]).toMatchObject({ categoryId: 'cat-rent', periodType: 'monthly', limitAmount: 1200 });
  });
});

describe('the period of an imported subscription or budget', () => {
  it('reads a count of months or weeks without "every", and refuses one no plan has', async () => {
    const subscriptions = repoMock([]);
    const ctx = buildContext({ vendorName: 0, amount: 1, frequency: 2 }, { Subscription: subscriptions });
    const results = await new SubscriptionsTarget().run(
      [
        ['ACME Insurance', '120.00', '12 months'],
        ['ACME Gym', '60.00', '3 months'],
        ['ACME Cleaning', '40.00', '2 weeks'],
        ['ACME Storage', '10.00', '4 weeks'],
      ],
      ctx,
      false,
    );
    expect(results.map(r => r.status)).toEqual(['created', 'created', 'created', 'error']);
    expect(subscriptions.save.mock.calls.map(([saved]) => saved.frequency)).toEqual([
      SubscriptionFrequency.ANNUAL,
      SubscriptionFrequency.QUARTERLY,
      SubscriptionFrequency.BIWEEKLY,
    ]);
  });

  it('gives a budget the period the sheet names, and refuses one a budget has none of', async () => {
    const budgets = repoMock([]);
    const ctx = buildContext({ category: 0, limit: 1, periodType: 2 }, { Budget: budgets });
    const results = await new BudgetsTarget().run(
      [
        ['Insurance', '1200', '12 months'],
        ['Travel', '900', '3 months'],
        ['Food', '400', 'Monat'],
        ['Fuel', '80', '2 weeks'],
      ],
      ctx,
      false,
    );
    expect(results.map(r => r.status)).toEqual(['created', 'created', 'created', 'error']);
    expect(results[3]).toMatchObject({ reason: 'periodType' });
    expect(budgets.save.mock.calls.map(([saved]) => saved.periodType)).toEqual([
      'annual',
      'quarterly',
      'monthly',
    ]);
  });
});

describe('TransactionsTarget', () => {
  it('skips fingerprints already in the workspace and infers the type from signs only when mixed', async () => {
    const transactions = repoMock();
    const ctx = buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions });
    const rows = [
      ['2026-09-01', 'Coffee', '-4.50'],
      ['2026-09-02', 'Salary', '3000'],
      ['bad', 'x', '1'],
    ];
    const results = await new TransactionsTarget().run(rows, ctx, true);
    expect(results.map(r => r.status)).toEqual(['created', 'created', 'error']);
    expect(results[2].reason).toBe('date');
    // The workspace's rows, outside the trash.
    expect(transactions.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: [
          expect.objectContaining({ workspaceId: WORKSPACE_ID }),
          expect.objectContaining({ workspaceId: WORKSPACE_ID, statement: expect.anything() }),
        ],
      }),
    );
  });

  it.each([true, false])('refuses a row past its currency limit on its own row (dry run: %s)', async dryRun => {
    const transactions = repoMock();
    const statements = repoMock();
    const ctx = buildContext(
      { date: 0, merchant: 1, amount: 2, currency: 3 },
      { Transaction: transactions, Statement: statements },
    );
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    const results = await new TransactionsTarget().run(
      [
        ['2026-09-01', 'Example Shop', '-1000000000000', 'KWD'],
        ['2026-09-02', 'Example Shop', '-999999999999.999', 'KWD'],
      ],
      ctx,
      dryRun,
    );
    expect(results.map(r => [r.status, r.reason])).toEqual([
      ['error', 'amount_too_large'],
      ['created', undefined],
    ]);
    if (!dryRun) {
      const saved = transactions.save.mock.calls[0][0] as Array<{ amount: number }>;
      expect(saved.map(tx => tx.amount)).toEqual([999_999_999_999.999]);
    }
  });

  it('treats an all-positive sheet without a type column as expenses', async () => {
    const transactions = repoMock();
    const statements = repoMock();
    const ctx = buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: statements });
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run(
      [
        ['2026-09-01', 'Coffee', '4.50'],
        ['2026-09-02', 'Lunch', '12'],
      ],
      ctx,
      false,
    );
    const saved = transactions.save.mock.calls[0][0] as Array<{ transactionType: TransactionType; debit: number | null }>;
    expect(saved.map(tx => tx.transactionType)).toEqual([TransactionType.EXPENSE, TransactionType.EXPENSE]);
    expect(saved[0].debit).toBe(4.5);
    expect(ctx.created[0]).toEqual({ kind: 'statement', id: 'id-1' });
    expect(statements.update).toHaveBeenCalledWith('id-1', expect.objectContaining({ fileData: expect.any(Buffer) }));
  });

  it('reads separate money-out and money-in columns, and rows with both or neither are errors', async () => {
    const transactions = repoMock();
    const ctx = buildContext({ date: 0, merchant: 1, amount: 2, credit: 3 }, { Transaction: transactions });
    const rows = [
      ['2026-09-01', 'ACME Store - Wireless Buds', '19.99', ''],
      ['2026-09-02', 'Employer One', '', '1500'],
      ['2026-09-03', 'Both Sides', '5', '5'],
      ['2026-09-04', 'Neither', '', ''],
    ];
    const results = await new TransactionsTarget().run(rows, ctx, true);
    expect(results.map(r => r.status)).toEqual(['created', 'created', 'error', 'error']);
    expect(results[2].reason).toBe('amount');
    expect(results[3].reason).toBe('amount');
  });

  it('books money in from a credit column as income even when no row spends', async () => {
    const transactions = repoMock();
    const statements = repoMock();
    const ctx = buildContext(
      { date: 0, merchant: 1, amount: 2, credit: 3 },
      { Transaction: transactions, Statement: statements },
    );
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run([['2026-09-02', 'Employer One', '', '1500']], ctx, false);
    const [saved] = transactions.save.mock.calls[0][0] as Array<{ transactionType: TransactionType; credit: number | null }>;
    expect(saved.transactionType).toBe(TransactionType.INCOME);
    expect(saved.credit).toBe(1500);
  });

  it('books the rows and their statement to the account chosen for the sheet', async () => {
    const accountId = '33333333-3333-4333-8333-333333333333';
    const ownerId = '44444444-4444-4444-8444-444444444444';
    const transactions = repoMock();
    const statements = repoMock();
    const wallets = {
      ...repoMock(),
      findOne: vi.fn().mockResolvedValue({ id: accountId, ownerMemberId: ownerId, currency: 'usd' }),
    };
    const ctx = {
      ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: statements, Wallet: wallets }),
      walletId: accountId,
      headers: ['Date', ' Merchant ', 'Amount'],
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-4.50']], ctx, false);

    expect(wallets.findOne).toHaveBeenCalledWith({ where: { id: accountId, workspaceId: WORKSPACE_ID } });
    const statement = statements.save.mock.calls[0][0] as { walletId: string; parsingDetails: Record<string, any> };
    expect(statement.walletId).toBe(accountId);
    expect(statement.parsingDetails.metadataExtracted).toEqual({ normalizedHeader: 'date merchant amount' });
    const [row] = transactions.save.mock.calls[0][0] as Array<{ walletId: string; ownerMemberId: string }>;
    expect(row).toEqual(expect.objectContaining({ walletId: accountId, ownerMemberId: ownerId }));
  });

  it('refuses an account in another currency than the sheet', async () => {
    const wallets = {
      ...repoMock(),
      findOne: vi.fn().mockResolvedValue({ id: 'w1', ownerMemberId: null, currency: 'EUR' }),
    };
    const statements = repoMock();
    const ctx = {
      ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: repoMock(), Statement: statements, Wallet: wallets }),
      walletId: 'w1',
    };
    await expect(
      new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-4.50']], ctx, false),
    ).rejects.toThrow();
    expect(statements.save).not.toHaveBeenCalled();
  });

  it('reads a month-first date column month-first once one date settles the order', async () => {
    const transactions = repoMock();
    const statements = repoMock();
    const ctx = buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: statements });
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run(
      [
        ['01/02/2026', 'Corner Cafe', '-4.50'],
        ['12/31/2026', 'Corner Cafe', '-5.00'],
      ],
      ctx,
      false,
    );
    const saved = transactions.save.mock.calls[0][0] as Array<{ transactionDate: Date }>;
    expect(saved.map(tx => tx.transactionDate.toISOString().slice(0, 10))).toEqual(['2026-01-02', '2026-12-31']);
  });

  describe('held to a period (filling a gap between statements)', () => {
    const period = { from: '2026-03-03', to: '2026-04-17' };
    const sheet = [
      ['2026-03-01', 'ACME Store - Wireless Buds', '-19.99'],
      ['2026-03-05', 'Corner Cafe', '-4.50'],
      ['2026-04-15', 'Employer One', '1500'],
      ['2026-04-20', 'Corner Cafe', '-5.00'],
    ];

    it('imports only the rows dated in it and skips the rest as outside_period', async () => {
      const ctx = { ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: repoMock() }), period };
      const results = await new TransactionsTarget().run(sheet, ctx, true);
      expect(results.map(r => r.status)).toEqual(['skipped', 'created', 'created', 'skipped']);
      expect(results[0].reason).toBe('outside_period');
      expect(results[3].reason).toBe('outside_period');
    });

    it('takes the period as the statement dates at the ends the sheet reaches past', async () => {
      const statements = repoMock();
      const ctx = {
        ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: repoMock(), Statement: statements }),
        period,
      };
      vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
      await new TransactionsTarget().run(sheet.slice(0, 3), ctx, false);
      const statement = statements.save.mock.calls[0][0] as { statementDateFrom: Date; statementDateTo: Date };
      // Rows before the period: the sheet covers its start. None after: it ends at its last row.
      expect(statement.statementDateFrom.toISOString().slice(0, 10)).toBe(period.from);
      expect(statement.statementDateTo.toISOString().slice(0, 10)).toBe('2026-04-15');
    });

    it('records a quiet period as an empty statement when the sheet reaches past both ends', async () => {
      const statements = repoMock();
      const ctx = {
        ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: repoMock(), Statement: statements }),
        period: { from: '2026-03-10', to: '2026-04-10' },
      };
      vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
      const results = await new TransactionsTarget().run([sheet[1], sheet[3]], ctx, false);
      expect(results.map(r => r.reason)).toEqual(['outside_period', 'outside_period']);
      const statement = statements.save.mock.calls[0][0] as {
        statementDateFrom: Date;
        statementDateTo: Date;
        totalTransactions: number;
      };
      expect(statement.statementDateFrom.toISOString().slice(0, 10)).toBe('2026-03-10');
      expect(statement.statementDateTo.toISOString().slice(0, 10)).toBe('2026-04-10');
      expect(statement.totalTransactions).toBe(0);
      expect(ctx.created).toEqual([{ kind: 'statement', id: expect.any(String) }]);
    });

    it('records no quiet period when the sheet stops short of one end or a row inside could not be read', async () => {
      const period = { from: '2026-03-10', to: '2026-04-10' };
      for (const rows of [
        [sheet[0], sheet[1]],
        [sheet[1], ['2026-03-20', 'Corner Cafe', 'n/a'], sheet[3]],
      ]) {
        const statements = repoMock();
        const ctx = {
          ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: repoMock(), Statement: statements }),
          period,
        };
        await new TransactionsTarget().run(rows, ctx, false);
        expect(statements.save).not.toHaveBeenCalled();
        expect(ctx.created).toEqual([]);
      }
    });

    it('reads signs over the whole sheet, so income inside stays income when only spending lies outside', async () => {
      const transactions = repoMock();
      const ctx = {
        ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() }),
        period: { from: '2026-04-01', to: '2026-04-30' },
      };
      vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
      await new TransactionsTarget().run(sheet.slice(0, 3), ctx, false);
      const [row] = transactions.save.mock.calls[0][0] as Array<{ transactionType: TransactionType }>;
      expect(row.transactionType).toBe(TransactionType.INCOME);
    });
  });
  describe('the same row twice', () => {
    const accountId = '33333333-3333-4333-8333-333333333333';
    const cafe = ['2026-03-10', 'Corner Cafe', '-3.50'];
    const fingerprintOf = (accountNumber: string) =>
      generateTransactionFingerprint({
        workspaceId: WORKSPACE_ID,
        accountNumber,
        date: cafe[0],
        amount: 3.5,
        currency: 'USD',
        direction: 'debit',
        merchant: cafe[1],
      });
    const withAccount = (transactions: RepoMock) => ({
      ...buildContext(
        { date: 0, merchant: 1, amount: 2 },
        {
          Transaction: transactions,
          Statement: repoMock(),
          Wallet: { ...repoMock(), findOne: vi.fn().mockResolvedValue({ id: accountId, ownerMemberId: null, currency: 'USD' }) },
        },
      ),
      walletId: accountId,
    });

    it('keeps both of two equal rows in one file, as two payments', async () => {
      const transactions = repoMock();
      const ctx = buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() });
      vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
      const results = await new TransactionsTarget().run([cafe, cafe], ctx, false);
      expect(results.map(r => r.status)).toEqual(['created', 'created']);
      const saved = transactions.save.mock.calls[0][0] as Array<{ amount: number; fingerprint: string }>;
      expect(saved.reduce((sum, tx) => sum + tx.amount, 0)).toBe(7);
      expect(saved.map(tx => tx.fingerprint)).toEqual([fingerprintOf(''), occurrenceFingerprint(fingerprintOf(''), 2)]);
    });

    it('creates nothing when the same two rows come again', async () => {
      const ctx = buildContext(
        { date: 0, merchant: 1, amount: 2 },
        {
          Transaction: repoMock([
            { fingerprint: fingerprintOf(''), walletId: null },
            { fingerprint: occurrenceFingerprint(fingerprintOf(''), 2), walletId: null },
          ]),
        },
      );
      const results = await new TransactionsTarget().run([cafe, cafe], ctx, true);
      expect(results.map(r => r.reason)).toEqual(['duplicate', 'duplicate']);
    });

    it('fingerprints the row with the account, so equal rows of two accounts both stay', async () => {
      const transactions = repoMock();
      const ctx = withAccount(transactions);
      vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
      const results = await new TransactionsTarget().run([cafe], ctx, false);
      expect(results.map(r => r.status)).toEqual(['created']);
      const [saved] = transactions.save.mock.calls[0][0] as Array<{ fingerprint: string }>;
      expect(saved.fingerprint).toBe(fingerprintOf(accountId));
    });

    it('still knows a row imported to the same account before the account was in the fingerprint', async () => {
      for (const walletId of [accountId, null]) {
        const ctx = withAccount(repoMock([{ fingerprint: fingerprintOf(''), walletId }]));
        const results = await new TransactionsTarget().run([cafe], ctx, true);
        expect(results.map(r => r.reason)).toEqual(['duplicate']);
      }
      const ctx = withAccount(repoMock([{ fingerprint: fingerprintOf(''), walletId: 'another-account' }]));
      const results = await new TransactionsTarget().run([cafe], ctx, true);
      expect(results.map(r => r.status)).toEqual(['created']);
    });

    it('numbers the account-less shape too, so one old row stands for one of two equal rows', async () => {
      const transactions = repoMock([{ fingerprint: fingerprintOf(''), walletId: accountId }]);
      const ctx = withAccount(transactions);
      vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
      const results = await new TransactionsTarget().run([cafe, cafe], ctx, false);
      expect(results.map(r => r.status)).toEqual(['skipped', 'created']);
      const saved = transactions.save.mock.calls[0][0] as Array<{ fingerprint: string }>;
      expect(saved.map(tx => tx.fingerprint)).toEqual([occurrenceFingerprint(fingerprintOf(accountId), 2)]);
    });

    it('knows a row imported into an account when the sheet comes again with no account', async () => {
      const wallets = { ...repoMock([{ id: accountId }]) };
      const transactions = repoMock([{ fingerprint: fingerprintOf(accountId), walletId: accountId }]);
      const ctx = buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Wallet: wallets });
      const results = await new TransactionsTarget().run([cafe], ctx, true);
      expect(results.map(r => r.reason)).toEqual(['duplicate']);
      expect(wallets.find).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: WORKSPACE_ID } }));
    });
  });
});

describe('the currency a re-imported row names', () => {
  const budget = { id: 'b-1', categoryId: 'cat-food', periodType: 'monthly', limitAmount: '500.00', currency: 'EUR' };
  const plan = {
    id: 'sub-1', vendorName: 'Acme Cloud', amount: '10.00', frequency: SubscriptionFrequency.MONTHLY,
    nextChargeDate: null, currency: 'EUR',
  };

  it.each([
    ['a currency column', { category: 0, limit: 1, currency: 2 }, ['Food', '500', 'usd']],
    ['the limit cell', { category: 0, limit: 1 }, ['Food', '500 USD']],
  ])('rewrites a budget when %s names another one', async (_label, mapping, row) => {
    const budgets = repoMock([{ ...budget }]);
    const ctx = buildContext(mapping as Record<string, number>, { Budget: budgets });

    const [result] = await new BudgetsTarget().run([row], ctx, false);

    expect(result.status).toBe('updated');
    // Old limits were in euros, so they leave the history.
    expect(budgets.update).toHaveBeenCalledWith('b-1', { limitAmount: 500, currency: 'USD', limitHistory: [], periodMoves: [] });
    expect(ctx.updated[0]).toMatchObject({ before: { currency: 'EUR' } });
  });

  it.each([
    ['no currency', ['Food', '500', '']],
    ['the same one in lower case', ['Food', '500', 'eur']],
  ])('leaves a budget alone when the row names %s', async (_label, row) => {
    const budgets = repoMock([{ ...budget }]);
    const ctx = buildContext({ category: 0, limit: 1, currency: 2 }, { Budget: budgets });

    const [result] = await new BudgetsTarget().run([row], ctx, false);

    expect(result).toMatchObject({ status: 'skipped', reason: 'unchanged' });
    expect(budgets.update).not.toHaveBeenCalled();
  });

  it('previews in a dry run what the import then does with each row', async () => {
    const rows = [
      ['Food', '500', ''],
      ['Food', '650', '', 'weekly'],
      ['Food', '700', 'usd', 'quarterly'],
      ['Garden', '90', ''],
    ];
    const existing = [
      { ...budget },
      { ...budget, id: 'b-2', periodType: 'weekly' },
      { ...budget, id: 'b-3', periodType: 'quarterly', limitAmount: '700.00' },
    ];
    const mapping = { category: 0, limit: 1, currency: 2, periodType: 3 };
    const preview = buildContext(mapping, { Budget: repoMock(existing) });
    // A dry run creates no category: one the file would create is not there yet.
    preview.category = vi.fn(async (name: string) => (name === 'Garden' ? null : 'cat-food'));
    const real = buildContext(mapping, { Budget: repoMock(existing.map(item => ({ ...item }))) });
    real.category = vi.fn(async (name: string) => `cat-${name.toLowerCase()}`);

    const dry = await new BudgetsTarget().run(rows, preview, true);
    const done = await new BudgetsTarget().run(rows, real, false);

    expect(dry).toEqual([
      { index: 0, status: 'skipped', reason: 'unchanged', id: 'b-1' },
      { index: 1, status: 'updated', id: 'b-2' },
      // Same limit, but the row names another currency: the budget is rewritten.
      { index: 2, status: 'updated', id: 'b-3' },
      { index: 3, status: 'created' },
    ]);
    expect(done.map(({ status }) => status)).toEqual(dry.map(({ status }) => status));
  });

  it('previews a new category named twice as one budget, and a name of signs as no category', async () => {
    const preview = buildContext({ category: 0, limit: 1 }, { Budget: repoMock([]) });
    preview.category = vi.fn(async () => null);

    const dry = await new BudgetsTarget().run(
      [
        ['Garden', '90'],
        ['garden.', '90'],
        ['Garden!', '120'],
        ['---', '50'],
      ],
      preview,
      true,
    );

    expect(dry).toEqual([
      { index: 0, status: 'created' },
      { index: 1, status: 'skipped', reason: 'unchanged' },
      { index: 2, status: 'updated' },
      { index: 3, status: 'error', reason: 'category' },
    ]);
  });

  it.each(['$500'])('does not take a currency from "%s"', async limit => {
    const budgets = repoMock([{ ...budget, currency: 'CAD' }]);
    const ctx = buildContext({ category: 0, limit: 1 }, { Budget: budgets });

    const [result] = await new BudgetsTarget().run([['Food', limit]], ctx, false);

    expect(result).toMatchObject({ status: 'skipped', reason: 'unchanged' });
  });

  it('refuses a limit carrying a word that names no currency, naming the word', async () => {
    const budgets = repoMock([{ ...budget, currency: 'CAD' }]);
    const ctx = buildContext({ category: 0, limit: 1 }, { Budget: budgets });

    const [result] = await new BudgetsTarget().run([['Food', '500 per']], ctx, false);

    expect(result).toMatchObject({ status: 'error', reason: 'unknown_currency', detail: 'per' });
    expect(budgets.update).not.toHaveBeenCalled();
  });

  it.each(['$', 'tbd'])('does not take a currency from a column saying "%s"', async currency => {
    const budgets = repoMock([{ ...budget, currency: 'CAD' }]);
    const ctx = buildContext({ category: 0, limit: 1, currency: 2 }, { Budget: budgets });

    const [result] = await new BudgetsTarget().run([['Food', '500', currency]], ctx, false);

    expect(result).toMatchObject({ status: 'skipped', reason: 'unchanged' });
  });

  it('updates a subscription whose price is the same number in another currency', async () => {
    const subscriptions = repoMock([{ ...plan }]);
    const ctx = buildContext({ vendorName: 0, amount: 1, currency: 2 }, { Subscription: subscriptions });

    const [result] = await new SubscriptionsTarget().run([['Acme Cloud', '10', 'USD']], ctx, false);

    expect(result.status).toBe('updated');
    expect(subscriptions.update).toHaveBeenCalledWith('sub-1', expect.objectContaining({ currency: 'USD' }));
  });

  it('keeps the currency of a subscription whose row changes only the amount', async () => {
    const subscriptions = repoMock([{ ...plan }]);
    const ctx = buildContext({ vendorName: 0, amount: 1 }, { Subscription: subscriptions });
    ctx.currency = 'USD';

    const [result] = await new SubscriptionsTarget().run([['Acme Cloud', '12']], ctx, false);

    expect(result.status).toBe('updated');
    expect(subscriptions.update).toHaveBeenCalledWith('sub-1', expect.objectContaining({ amount: 12, currency: 'EUR' }));
  });

  it.each(['every 2 months', 'bimonthly', 'every 2 years', 'twice a month'])(
    'refuses a subscription row billed "%s", which no plan has a value for',
    async frequency => {
      const subscriptions = repoMock([]);
      const ctx = buildContext({ vendorName: 0, amount: 1, frequency: 2 }, { Subscription: subscriptions });

      const [result] = await new SubscriptionsTarget().run([['Acme Cloud', '10', frequency]], ctx, false);

      expect(result).toMatchObject({ status: 'error', reason: 'frequency' });
      expect(subscriptions.save).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['no currency', ['Acme Cloud', '10', '']],
    ['the same one in lower case', ['Acme Cloud', '10', 'eur']],
  ])('leaves a subscription alone when the row names %s', async (_label, row) => {
    const subscriptions = repoMock([{ ...plan }]);
    const ctx = buildContext({ vendorName: 0, amount: 1, currency: 2 }, { Subscription: subscriptions });

    const [result] = await new SubscriptionsTarget().run([row], ctx, false);

    expect(result).toMatchObject({ status: 'skipped', reason: 'unchanged' });
  });
});

describe('the currency a symbol in the amount names (#1732, #1736)', () => {
  const accountId = '55555555-5555-4555-8555-555555555555';

  /** A sheet imported into an account in `accountCurrency`, the wizard sending that currency too. */
  const intoAccount = (accountCurrency: string) => {
    const transactions = repoMock();
    const statements = repoMock();
    const wallets = {
      ...repoMock(),
      findOne: vi.fn().mockResolvedValue({ id: accountId, ownerMemberId: null, currency: accountCurrency }),
    };
    const ctx = {
      ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: statements, Wallet: wallets }),
      walletId: accountId,
      currency: accountCurrency,
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    return { ctx, transactions };
  };
  const savedCurrencies = (transactions: RepoMock): string[] =>
    (transactions.save.mock.calls[0][0] as Array<{ currency: string }>).map(row => row.currency);

  it.each([
    ['CAD', ['-$40.00', '-$4.50', '$2,000.00']],
    ['AUD', ['-$12.00', '-$7.25']],
    ['CNY', ['-¥88.00', '¥1,200']],
  ])('imports "$" or "¥" amounts into a %s account in its currency', async (currency, amounts) => {
    const rows = amounts.map((amount, day) => [`2026-09-0${day + 1}`, 'Corner Cafe', amount]);
    const dry = intoAccount(currency);
    const preview = await new TransactionsTarget().run(rows, dry.ctx, true);
    expect(preview.map(result => result.status)).toEqual(amounts.map(() => 'created'));

    const { ctx, transactions } = intoAccount(currency);
    await new TransactionsTarget().run(rows, ctx, false);
    expect(savedCurrencies(transactions)).toEqual(amounts.map(() => currency));
  });

  it('books "$" amounts in the chosen currency when no account is chosen', async () => {
    const transactions = repoMock();
    const ctx = {
      ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() }),
      currency: 'CAD',
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-$40.00']], ctx, false);
    expect(savedCurrencies(transactions)).toEqual(['CAD']);
  });

  it('books "₪" amounts in ILS although the chosen currency is EUR', async () => {
    const transactions = repoMock();
    const ctx = {
      ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() }),
      currency: 'EUR',
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run(
      [
        ['2026-09-01', 'Corner Cafe', '₪ 75.00'],
        ['2026-09-02', 'Corner Cafe', '-₪12.50'],
      ],
      ctx,
      false,
    );
    const saved = transactions.save.mock.calls[0][0] as Array<{ currency: string; amount: number; transactionType: TransactionType }>;
    expect(saved.map(row => [row.currency, row.amount, row.transactionType])).toEqual([
      ['ILS', 75, TransactionType.INCOME],
      ['ILS', 12.5, TransactionType.EXPENSE],
    ]);
  });

  it('refuses "€" amounts for a USD account with the currency mismatch', async () => {
    const { ctx } = intoAccount('USD');
    await expect(
      new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-€4.50']], ctx, true),
    ).rejects.toMatchObject({
      response: {
        code: 'WALLET_STATEMENT_CURRENCY_MISMATCH',
        params: { walletCurrency: 'USD', currency: 'EUR' },
      },
    });
  });

  /** The mismatch refusal, the same in a dry run and a real import. */
  const refusal = (walletCurrency: string, currency: string) => ({
    response: { code: 'WALLET_STATEMENT_CURRENCY_MISMATCH', params: { walletCurrency, currency } },
  });

  it.each([
    ['"$" into an EUR account', 'EUR', ['-$40.00'], 'USD'],
    ['"US$" into a CAD account', 'CAD', ['-US$40.00'], 'USD'],
    ['"US $" into a CAD account', 'CAD', ['-US $40.00'], 'USD'],
    ['"$40 EUR" into a CAD account', 'CAD', ['-$40 EUR'], 'EUR'],
    ['"$40 usd" into a CAD account', 'CAD', ['-$40 usd'], 'USD'],
    ['"us $40" into an AUD account', 'AUD', ['-us $40'], 'USD'],
    ['"cad $40" into an AUD account', 'AUD', ['-cad $40'], 'CAD'],
    ['"40 USD all" into a CAD account', 'CAD', ['-40 USD all'], 'USD'],
    ['"40 usd net" into a CAD account', 'CAD', ['-40 usd net'], 'USD'],
    ['"net 40 eur" into a CAD account', 'CAD', ['net -40 eur'], 'EUR'],
    ['"¥" into a USD account', 'USD', ['-¥40'], 'JPY'],
    ['a "€" row after a "$" row', 'CAD', ['-$40.00', '-€4.50'], 'EUR'],
    ['a "₪" row after a plain row', 'CAD', ['-40.00', '-₪12.50'], 'ILS'],
    ['a "zł" row after a "$" row', 'CAD', ['-$40.00', '-12,50 zł'], 'PLN'],
    ['a "€" row after a plain row', 'CAD', ['-40.00', '-€4.50'], 'EUR'],
  ])('refuses %s with the currency mismatch, dry run too', async (_label, account, amounts, currency) => {
    const rows = amounts.map((amount, day) => [`2026-09-0${day + 1}`, 'Corner Cafe', amount]);
    for (const dryRun of [true, false]) {
      const { ctx, transactions } = intoAccount(account);
      await expect(new TransactionsTarget().run(rows, ctx, dryRun)).rejects.toMatchObject(refusal(account, currency));
      expect(transactions.save).not.toHaveBeenCalled();
    }
  });

  it('reads "$" as the chosen account\'s dollar even when the import names another currency', async () => {
    const { ctx, transactions } = intoAccount('CAD');
    await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-$40.00']], { ...ctx, currency: 'EUR' }, false);
    expect(savedCurrencies(transactions)).toEqual(['CAD']);
  });

  it('keeps "$" in USD with no account and EUR chosen, as before', async () => {
    const transactions = repoMock();
    const ctx = {
      ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() }),
      currency: 'EUR',
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-$40.00']], ctx, false);
    expect(savedCurrencies(transactions)).toEqual(['USD']);
  });

  it.each([
    ['CAD', 'CAD'],
    ['EUR', 'USD'],
  ])('creates a dollar-sign budget with %s chosen in %s', async (chosen, currency) => {
    const budgets = repoMock();
    const ctx = { ...buildContext({ category: 0, limit: 1 }, { Budget: budgets }), currency: chosen };
    await new BudgetsTarget().run([['Food', '$500']], ctx, false);
    expect(budgets.save.mock.calls[0][0]).toMatchObject({ limitAmount: 500, currency });
  });

  it.each([true, false])('refuses a row whose amount names no known currency (dry run %s)', async dryRun => {
    const { ctx, transactions } = intoAccount('CAD');
    const results = await new TransactionsTarget().run(
      [
        ['2026-09-01', 'Corner Cafe', '-$4.50'],
        ['2026-09-02', 'Corner Cafe', '-40 din'],
      ],
      ctx,
      dryRun,
    );
    expect(results[0].status).toBe('created');
    expect(results[1]).toEqual({ index: 1, status: 'error', reason: 'unknown_currency', detail: 'din' });
    if (!dryRun) expect(savedCurrencies(transactions)).toEqual(['CAD']);
  });

  it('books "lei" in RON for a RON account', async () => {
    const { ctx, transactions } = intoAccount('RON');
    await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-40 lei']], ctx, false);
    expect(savedCurrencies(transactions)).toEqual(['RON']);
  });

  it.each([
    ['-AUS$40', 'unknown_currency', 'AUS$'],
    ['-XY$40', 'unknown_currency', 'XY$'],
    ['-US$40 CAD', 'two_currencies', 'US$ / CAD'],
    ['-CAD$40 USD', 'two_currencies', 'CAD$ / USD'],
    ['-C $40', 'unknown_currency', 'C $'],
    ['-40 usd eur', 'two_currencies', 'usd / eur'],
    ['-A $40', 'unknown_currency', 'A $'],
  ])('refuses the row "%s" in a CAD account, naming what it wrote', async (amount, reason, detail) => {
    for (const dryRun of [true, false]) {
      const { ctx, transactions } = intoAccount('CAD');
      const results = await new TransactionsTarget().run(
        [
          ['2026-09-01', 'Corner Cafe', '-$4.50'],
          ['2026-09-02', 'Corner Cafe', amount],
        ],
        ctx,
        dryRun,
      );
      expect(results[1]).toEqual({ index: 1, status: 'error', reason, detail });
      if (!dryRun) expect(savedCurrencies(transactions)).toEqual(['CAD']);
    }
  });

  it.each([
    ['J$40', 'JMD'],
    ['TT$40', 'TTD'],
    ['Bds$40', 'BBD'],
  ])('books "%s" in %s for an account in it', async (amount, currency) => {
    const { ctx, transactions } = intoAccount(currency);
    await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', amount]], ctx, false);
    expect(savedCurrencies(transactions)).toEqual([currency]);
  });

  it('reads "$" in the money-in column as the CAD account\'s dollar', async () => {
    const transactions = repoMock();
    const wallets = {
      ...repoMock(),
      findOne: vi.fn().mockResolvedValue({ id: accountId, ownerMemberId: null, currency: 'CAD' }),
    };
    const ctx = {
      ...buildContext(
        { date: 0, merchant: 1, amount: 2, credit: 3 },
        { Transaction: transactions, Statement: repoMock(), Wallet: wallets },
      ),
      walletId: accountId,
      currency: 'EUR',
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run(
      [
        ['2026-09-01', 'Corner Cafe', '$4.50', ''],
        ['2026-09-02', 'Employer One', '', '$2,000.00'],
      ],
      ctx,
      false,
    );
    expect(savedCurrencies(transactions)).toEqual(['CAD', 'CAD']);
  });

  it.each([
    ['USD', '-U$S 40', 'USD'],
    ['USD', '-40 USD all', 'USD'],
    ['CAD', '-40 all-in', 'CAD'],
    ['AUD', '-10 top-up', 'AUD'],
    ['CAD', '-40/cup', 'CAD'],
    ['USD', '-40 usd net', 'USD'],
    ['CAD', 'Paid -40 for all', 'CAD'],
  ])('imports into a %s account "%s" in %s, as main did', async (account, amount, currency) => {
    const { ctx, transactions } = intoAccount(account);
    const [result] = await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', amount]], ctx, false);
    expect(result.status).toBe('created');
    expect(savedCurrencies(transactions)).toEqual([currency]);
  });

  it('books "₹" amounts in INR although the chosen currency is EUR', async () => {
    const transactions = repoMock();
    const ctx = {
      ...buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() }),
      currency: 'EUR',
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run([['2026-09-01', 'Corner Cafe', '-₹1,500.00']], ctx, false);
    const saved = transactions.save.mock.calls[0][0] as Array<{ currency: string; amount: number }>;
    expect(saved.map(row => [row.currency, row.amount])).toEqual([['INR', 1500]]);
  });

  it('reads "$" in the money-in column as the dollar picked for an import with no account', async () => {
    const transactions = repoMock();
    const ctx = {
      ...buildContext(
        { date: 0, merchant: 1, amount: 2, credit: 3 },
        { Transaction: transactions, Statement: repoMock() },
      ),
      currency: 'AUD',
    };
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    await new TransactionsTarget().run([['2026-09-02', 'Employer One', '', '$2,000.00']], ctx, false);
    expect(savedCurrencies(transactions)).toEqual(['AUD']);
  });

  it('imports notes beside the amount in a USD currency column as before', async () => {
    const cells = [
      '500 per', '40 net', '12 fee', '3 pcs', '40 tax', '100 off', '2 qty', '40net', '40 (net)',
      '$40 net', '40 USD net', 'Tea 3.00', '40.00 incl VAT', '$9.99/mon', '$40 GST',
    ];
    const transactions = repoMock();
    const ctx = buildContext(
      { date: 0, merchant: 1, amount: 2, currency: 3 },
      { Transaction: transactions, Statement: repoMock() },
    );
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    const rows = cells.map((amount, day) => [`2026-09-${String(day + 1).padStart(2, '0')}`, `Shop ${day}`, amount, 'USD']);
    const results = await new TransactionsTarget().run(rows, ctx, false);
    expect(results.map(result => result.status)).toEqual(cells.map(() => 'created'));
    expect(savedCurrencies(transactions)).toEqual(cells.map(() => 'USD'));
  });

  it('refuses a lone unknown word with no currency column, naming it', async () => {
    const transactions = repoMock();
    const ctx = buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() });
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    const results = await new TransactionsTarget().run(
      [
        ['2026-09-01', 'Shop One', 'Tea 3.00'],
        ['2026-09-02', 'Shop Two', '40net'],
      ],
      ctx,
      false,
    );
    expect(results[0]).toEqual({ index: 0, status: 'error', reason: 'unknown_currency', detail: 'Tea' });
    expect(results[1].status).toBe('created');
  });

  it('refuses a lone unknown word written before the figure, and lets "kr" through', async () => {
    const transactions = repoMock();
    const ctx = buildContext({ date: 0, merchant: 1, amount: 2 }, { Transaction: transactions, Statement: repoMock() });
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    const results = await new TransactionsTarget().run(
      [
        ['2026-09-01', 'Shop One', 'per 12.00'],
        ['2026-09-02', 'Shop Two', '40 kr'],
      ],
      ctx,
      false,
    );
    expect(results[0]).toEqual({ index: 0, status: 'error', reason: 'unknown_currency', detail: 'per' });
    expect(results[1].status).toBe('created');
    expect(savedCurrencies(transactions)).toEqual(['USD']);
  });

  describe('a re-imported row whose amount states no currency keeps the stored one', () => {
    const plan = (currency: string) => ({
      id: 'sub-1', vendorName: 'Acme Cloud', amount: '40.00', frequency: SubscriptionFrequency.MONTHLY,
      nextChargeDate: null, currency,
    });
    const budget = (currency: string) => ({
      id: 'b-1', categoryId: 'cat-food', periodType: 'monthly', limitAmount: '40.00', currency,
    });

    it.each([
      ['J$40', 'JMD'],
      ['Coffee $40', 'CAD'],
      ['$40 all', 'CAD'],
      ['$40 top', 'AUD'],
      ['40 all-in', 'CAD'],
      ['40 top-up', 'CAD'],
      ['40 (all in)', 'CAD'],
      ['40/cup', 'CAD'],
      ['Paid 40 for all', 'CAD'],
    ])('subscription: "%s" leaves %s', async (amount, currency) => {
      const subscriptions = repoMock([plan(currency)]);
      const ctx = buildContext({ vendorName: 0, amount: 1 }, { Subscription: subscriptions });
      const [result] = await new SubscriptionsTarget().run([['Acme Cloud', amount]], ctx, false);
      expect(result).toMatchObject({ status: 'skipped', reason: 'unchanged' });
      expect(subscriptions.update).not.toHaveBeenCalled();
    });

    it.each([
      ['J$40', 'JMD'],
      ['Coffee $40', 'CAD'],
      ['$40 all', 'CAD'],
      ['40 all-in', 'CAD'],
      ['Paid 40 for all', 'CAD'],
    ])('budget: "%s" leaves %s', async (limit, currency) => {
      const budgets = repoMock([budget(currency)]);
      const ctx = buildContext({ category: 0, limit: 1 }, { Budget: budgets });
      const [result] = await new BudgetsTarget().run([['Food', limit]], ctx, false);
      expect(result).toMatchObject({ status: 'skipped', reason: 'unchanged' });
      expect(budgets.update).not.toHaveBeenCalled();
    });

    it.each([
      ['AUS$40', 'unknown_currency', 'AUS$'],
      ['US$40 CAD', 'two_currencies', 'US$ / CAD'],
    ])('subscription and budget: "%s" is refused and changes nothing', async (amount, reason, detail) => {
      const subscriptions = repoMock([plan('AUD')]);
      const [planResult] = await new SubscriptionsTarget().run(
        [['Acme Cloud', amount]],
        buildContext({ vendorName: 0, amount: 1 }, { Subscription: subscriptions }),
        false,
      );
      const budgets = repoMock([budget('AUD')]);
      const [budgetResult] = await new BudgetsTarget().run(
        [['Food', amount]],
        buildContext({ category: 0, limit: 1 }, { Budget: budgets }),
        false,
      );
      for (const result of [planResult, budgetResult]) {
        expect(result).toMatchObject({ status: 'error', reason, detail });
      }
      expect(subscriptions.update).not.toHaveBeenCalled();
      expect(budgets.update).not.toHaveBeenCalled();
    });
  });

  describe('a word that names no currency, in every target', () => {
    it('payables', async () => {
      const payables = repoMock();
      const [result] = await new PayablesTarget().run(
        [['Electric Co', '120 din']],
        buildContext({ vendor: 0, amount: 1 }, { Payable: payables }),
        false,
      );
      expect(result).toEqual({ index: 0, status: 'error', reason: 'unknown_currency', detail: 'din' });
      expect(payables.save).not.toHaveBeenCalled();
    });

    it('subscriptions', async () => {
      const subscriptions = repoMock();
      const [result] = await new SubscriptionsTarget().run(
        [['Acme Cloud', '9.99 din', 'monthly']],
        buildContext({ vendorName: 0, amount: 1, frequency: 2 }, { Subscription: subscriptions }),
        false,
      );
      expect(result).toEqual({ index: 0, status: 'error', reason: 'unknown_currency', detail: 'din' });
      expect(subscriptions.save).not.toHaveBeenCalled();
    });

    it('invoices', async () => {
      const invoices = repoMock();
      const clients = repoMock();
      const [result] = await new InvoicesTarget().run(
        [['Client One', '2026-09-01', '300 din']],
        buildContext({ client: 0, issueDate: 1, amount: 2 }, { Invoice: invoices, Client: clients, InvoiceLineItem: repoMock() }),
        false,
      );
      expect(result).toEqual({ index: 0, status: 'error', reason: 'unknown_currency', detail: 'din' });
      expect(invoices.save).not.toHaveBeenCalled();
      expect(clients.save).not.toHaveBeenCalled();
    });

    it('metals', async () => {
      const holdings = repoMock();
      const accounts = { ...repoMock(), findOne: vi.fn().mockResolvedValue({ id: 'metals-1' }) };
      const [result] = await new MetalsTarget().run(
        [['gold', '1', '2400 din']],
        buildContext({ metal: 0, unitWeight: 1, cost: 2 }, { InvestmentHolding: holdings, BalanceAccount: accounts }),
        false,
      );
      expect(result).toEqual({ index: 0, status: 'error', reason: 'unknown_currency', detail: 'din' });
      expect(holdings.save).not.toHaveBeenCalled();
    });

    it('payables, invoices and metals refuse two currencies in one amount too', async () => {
      const payables = repoMock();
      const [payable] = await new PayablesTarget().run(
        [['Electric Co', 'US$120 CAD']],
        buildContext({ vendor: 0, amount: 1 }, { Payable: payables }),
        false,
      );
      const invoices = repoMock();
      const [invoice] = await new InvoicesTarget().run(
        [['Client One', '2026-09-01', 'AUS$300']],
        buildContext({ client: 0, issueDate: 1, amount: 2 }, { Invoice: invoices, Client: repoMock(), InvoiceLineItem: repoMock() }),
        false,
      );
      const holdings = repoMock();
      const accounts = { ...repoMock(), findOne: vi.fn().mockResolvedValue({ id: 'metals-1' }) };
      const [metal] = await new MetalsTarget().run(
        [['gold', '1', '€2,400 USD']],
        buildContext({ metal: 0, unitWeight: 1, cost: 2 }, { InvestmentHolding: holdings, BalanceAccount: accounts }),
        false,
      );
      expect(payable).toEqual({ index: 0, status: 'error', reason: 'two_currencies', detail: 'US$ / CAD' });
      expect(invoice).toEqual({ index: 0, status: 'error', reason: 'unknown_currency', detail: 'AUS$' });
      expect(metal).toEqual({ index: 0, status: 'error', reason: 'two_currencies', detail: '€ / USD' });
      expect(payables.save).not.toHaveBeenCalled();
      expect(invoices.save).not.toHaveBeenCalled();
      expect(holdings.save).not.toHaveBeenCalled();
    });

    it('none of them when the currency column names one', async () => {
      const payables = repoMock();
      const [result] = await new PayablesTarget().run(
        [['Electric Co', '120 net', 'usd']],
        buildContext({ vendor: 0, amount: 1, currency: 2 }, { Payable: payables }),
        false,
      );
      expect(result.status).toBe('created');
      expect(payables.save.mock.calls[0][0]).toMatchObject({ amount: 120, currency: 'USD' });
    });
  });

  describe('"$" with a dollar chosen for the import, in every target', () => {
    const withCad = (mapping: Record<string, number>, repos: Record<string, RepoMock>) => ({
      ...buildContext(mapping, repos),
      currency: 'CAD',
    });

    it('payables', async () => {
      const payables = repoMock();
      await new PayablesTarget().run([['Electric Co', '$120.50']], withCad({ vendor: 0, amount: 1 }, { Payable: payables }), false);
      expect(payables.save.mock.calls[0][0]).toMatchObject({ amount: 120.5, currency: 'CAD' });
    });

    it('subscriptions', async () => {
      const subscriptions = repoMock();
      await new SubscriptionsTarget().run(
        [['Acme Cloud', '$9.99', 'monthly']],
        withCad({ vendorName: 0, amount: 1, frequency: 2 }, { Subscription: subscriptions }),
        false,
      );
      expect(subscriptions.save.mock.calls[0][0]).toMatchObject({ currency: 'CAD' });
    });

    it('invoices', async () => {
      const invoices = repoMock();
      const clients = repoMock();
      const lines = repoMock();
      await new InvoicesTarget().run(
        [['Client One', '2026-09-01', '$300.00']],
        withCad({ client: 0, issueDate: 1, amount: 2 }, { Invoice: invoices, Client: clients, InvoiceLineItem: lines }),
        false,
      );
      expect(invoices.save.mock.calls[0][0]).toMatchObject({ total: 300, currency: 'CAD' });
      expect(clients.save.mock.calls[0][0]).toMatchObject({ currency: 'CAD' });
    });

    it('metals', async () => {
      const holdings = repoMock();
      const accounts = { ...repoMock(), findOne: vi.fn().mockResolvedValue({ id: 'metals-1' }) };
      await new MetalsTarget().run(
        [['gold', '1', '$2,400.00']],
        withCad({ metal: 0, unitWeight: 1, cost: 2 }, { InvestmentHolding: holdings, BalanceAccount: accounts }),
        false,
      );
      expect(holdings.save.mock.calls[0][0]).toMatchObject({ costTotal: 2400, costCurrency: 'CAD' });
    });

    it('metals keep a lot whose cost reads "tbd": there is no figure to name a currency for', async () => {
      const holdings = repoMock();
      const accounts = { ...repoMock(), findOne: vi.fn().mockResolvedValue({ id: 'metals-1' }) };
      const [result] = await new MetalsTarget().run(
        [['gold', '1', 'tbd']],
        withCad({ metal: 0, unitWeight: 1, cost: 2 }, { InvestmentHolding: holdings, BalanceAccount: accounts }),
        false,
      );
      expect(result.status).toBe('created');
      expect(holdings.save.mock.calls[0][0]).toMatchObject({ costTotal: null, costCurrency: null });
    });
  });
});

describe('a month-first date column once one date settles the order (#1922)', () => {
  // `01/15/2026` reads only month first, so `02/03/2026` in the same column is 3 February.
  const SETTLES = '01/15/2026';
  const AMBIGUOUS = '02/03/2026';
  const day = (value: unknown) => new Date(value as string | Date).toISOString().slice(0, 10);

  it('reads a payable due date month first', async () => {
    const payables = repoMock();
    const ctx = buildContext({ vendor: 0, amount: 1, dueDate: 2 }, { Payable: payables });
    await new PayablesTarget().run(
      [
        ['ACME Rent', '1500', SETTLES],
        ['ACME Power', '120', AMBIGUOUS],
      ],
      ctx,
      false,
    );
    expect(payables.save.mock.calls.map(([saved]) => day(saved.dueDate))).toEqual(['2026-01-15', '2026-02-03']);
  });

  it('reads a subscription next charge date month first', async () => {
    const subscriptions = repoMock();
    const ctx = buildContext({ vendorName: 0, amount: 1, nextChargeDate: 2 }, { Subscription: subscriptions });
    await new SubscriptionsTarget().run(
      [
        ['ACME Music', '9.99', SETTLES],
        ['ACME Video', '15.49', AMBIGUOUS],
      ],
      ctx,
      false,
    );
    expect(subscriptions.save.mock.calls.map(([saved]) => day(saved.nextChargeDate))).toEqual([
      '2026-01-15',
      '2026-02-03',
    ]);
  });

  it('reads invoice issue and due dates month first', async () => {
    const invoices = repoMock();
    const ctx = buildContext(
      { client: 0, amount: 1, issueDate: 2, dueDate: 3 },
      { Invoice: invoices, Client: repoMock(), InvoiceLineItem: repoMock() },
    );
    await new InvoicesTarget().run([['Member One', '500', AMBIGUOUS, SETTLES]], ctx, false);
    const saved = invoices.save.mock.calls[0][0];
    expect([saved.issueDate, saved.dueDate]).toEqual(['2026-02-03', '2026-01-15']);
  });

  it('reads an invoice due date month first when the issue date settles the order', async () => {
    const invoices = repoMock();
    const ctx = buildContext(
      { client: 0, amount: 1, issueDate: 2, dueDate: 3 },
      { Invoice: invoices, Client: repoMock(), InvoiceLineItem: repoMock() },
    );
    await new InvoicesTarget().run([['Member One', '500', SETTLES, AMBIGUOUS]], ctx, false);
    const saved = invoices.save.mock.calls[0][0];
    expect([saved.issueDate, saved.dueDate]).toEqual(['2026-01-15', '2026-02-03']);
  });

  it('reads a metal lot acquisition date month first', async () => {
    const holdings = repoMock();
    const accounts = { ...repoMock(), findOne: vi.fn().mockResolvedValue({ id: 'metals-1' }) };
    const ctx = buildContext(
      { metal: 0, unitWeight: 1, purity: 2, acquiredOn: 3 },
      { InvestmentHolding: holdings, BalanceAccount: accounts },
    );
    await new MetalsTarget().run(
      [
        ['gold', '1', '999.9', SETTLES],
        ['silver', '1', '999', AMBIGUOUS],
      ],
      ctx,
      false,
    );
    expect(holdings.save.mock.calls.map(([saved]) => saved.acquiredOn)).toEqual(['2026-01-15', '2026-02-03']);
  });
});
