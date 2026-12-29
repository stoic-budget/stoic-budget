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

  it.each(['$500', '500 per'])('does not take a currency from "%s"', async limit => {
    const budgets = repoMock([{ ...budget, currency: 'CAD' }]);
    const ctx = buildContext({ category: 0, limit: 1 }, { Budget: budgets });

    const [result] = await new BudgetsTarget().run([['Food', limit]], ctx, false);

    expect(result).toMatchObject({ status: 'skipped', reason: 'unchanged' });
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
