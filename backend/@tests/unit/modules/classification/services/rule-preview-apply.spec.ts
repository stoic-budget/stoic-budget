import { CategorizationRule } from '@/entities/categorization-rule.entity';
import {
  type Transaction,
  TransactionCategorySource,
  TransactionType,
} from '@/entities/transaction.entity';
import type { AuditService } from '@/modules/audit/audit.service';
import { ClassificationService } from '@/modules/classification/services/classification.service';
import { RuleApplicationService } from '@/modules/classification/services/rule-application.service';

const WORKSPACE = 'workspace-1';
const ME = 'member-me';
const PARTNER = 'member-partner';
const STORE = 'ACME Store - Wireless Buds';

function row(id: string, overrides: Partial<Transaction> = {}): Transaction {
  return {
    id,
    workspaceId: WORKSPACE,
    counterpartyName: STORE,
    paymentPurpose: 'Card payment',
    transactionDate: '2026-10-01',
    debit: 25,
    credit: null,
    amount: 25,
    categoryId: null,
    categorySource: null,
    isPrivate: false,
    ownerMemberId: null,
    ...overrides,
  } as unknown as Transaction;
}

const storeRule = {
  id: 'rule-1',
  workspaceId: WORKSPACE,
  name: 'ACME is electronics',
  conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'acme store' }],
  result: { categoryId: 'cat-electronics' },
  priority: 0,
  isActive: true,
} as unknown as CategorizationRule;

function build(
  rows: Transaction[],
  options: { ownsRefs?: boolean; rules?: unknown[]; allRules?: unknown[]; tags?: string[] } = {},
) {
  const query = {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getMany: vi.fn(async () => rows),
  };
  const tax = { reassess: vi.fn(async () => 0) };
  // Every rule of the workspace, best first, as the preview reads them to rank.
  const allRules = { find: vi.fn(async () => options.allRules ?? []) };
  // The tags of the workspace that still exist; every category and account a rule names is its own.
  const tags = {
    countBy: async ({ id }: { id: { value: string[] } }) => id.value.length,
    find: vi.fn(async ({ where }: { where: { id: { value: string[] } } }) =>
      where.id.value.filter(id => (options.tags ?? []).includes(id)).map(id => ({ id })),
    ),
  };
  const manager = {
    getRepository: (entity: unknown) => (entity === CategorizationRule ? allRules : tags),
    query: vi.fn(async () => undefined),
  };
  const transactions = {
    createQueryBuilder: vi.fn(() => query),
    update: vi.fn(async () => undefined),
    manager,
  };
  const rules = {
    find: vi.fn(async () => options.rules ?? []),
    update: vi.fn(async () => undefined),
  };
  const wallets = {
    manager: {
      getRepository: () => ({
        countBy: async ({ id }: { id: { value: string[] } }) =>
          options.ownsRefs === false ? 0 : id.value.length,
      }),
    },
  };
  const cache = { get: vi.fn(), set: vi.fn() };
  const audit = { createEvent: vi.fn(), createBatchEvents: vi.fn() };
  const service = new ClassificationService(
    {} as never,
    transactions as never,
    {} as never,
    {} as never,
    {} as never,
    wallets as never,
    rules as never,
    {} as never,
    cache as never,
    audit as unknown as AuditService,
  );
  const rulesService = new RuleApplicationService(
    transactions as never,
    service,
    audit as unknown as AuditService,
    tax as never,
    cache as never,
  );
  return { service, rulesService, query, transactions, rules, cache, audit, manager, tax };
}

describe('rule preview', () => {
  it('counts matches and how many of them nobody decided', async () => {
    const { rulesService } = build([
      row('open'),
      row('picked', { categoryId: 'cat-food', categorySource: TransactionCategorySource.MANUAL }),
      row('guessed', { categoryId: 'cat-food', categorySource: TransactionCategorySource.HISTORY }),
      row('other', { counterpartyName: 'Corner Bakery' }),
    ]);

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
    });

    expect(preview.totalTransactions).toBe(4);
    expect(preview.matchedTransactions).toBe(3);
    expect(preview.overridable).toBe(2);
    expect(preview.truncated).toBe(false);
    expect(preview.matches.map(match => match.id)).toEqual(['open', 'picked', 'guessed']);
    expect(preview.matches[0].matchReason).toBe('counterparty_name contains "acme store"');
  });

  it("leaves another member's private row out, even for a rule on the amount", async () => {
    const { rulesService } = build([
      row('mine'),
      row('theirs', { isPrivate: true, ownerMemberId: PARTNER }),
    ]);

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: [{ field: 'amount', operator: 'greater_than', value: 10 }],
    });

    expect(preview.matches.map(match => match.id)).toEqual(['mine']);
    expect(preview.totalTransactions).toBe(1);
  });

  it('scopes the scan to the workspace and to the ids asked for', async () => {
    const { rulesService, query } = build([row('a')]);

    await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      transactionIds: ['a'],
    });

    expect(query.where).toHaveBeenCalledWith('transaction.workspaceId = :workspaceId', {
      workspaceId: WORKSPACE,
    });
    expect(query.andWhere).toHaveBeenCalledWith('transaction.id IN (:...transactionIds)', {
      transactionIds: ['a'],
    });
  });

  it('says when there were more rows than it looked at', async () => {
    const { rulesService } = build(Array.from({ length: 5001 }, (_, index) => row(`tx-${index}`)));

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
    });

    expect(preview.truncated).toBe(true);
    expect(preview.totalTransactions).toBe(5000);
    expect(preview.matches).toHaveLength(50);
  });
});

describe('the amount a rule preview names', () => {
  it('is the side that carries money, though the empty one is stored as 0.00', async () => {
    const { rulesService } = build([
      row('in', { debit: '0.00', credit: '100.00' } as unknown as Partial<Transaction>),
      row('out', { debit: '45.90', credit: '0.00' } as unknown as Partial<Transaction>),
    ]);

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
    });

    expect(preview.matches.map(match => match.amount)).toEqual(['100.00', '45.90']);
  });
});

describe('rule preview against the rules ranked above', () => {
  const bakeryFirst = {
    id: 'rule-top',
    name: 'Anything with buds is a gift',
    conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'wireless buds' }],
    result: { categoryId: 'cat-gifts' },
    isActive: true,
  };

  it('marks the matches whose category a higher rule sets, and counts them', async () => {
    const { rulesService } = build([row('buds'), row('cable', { counterpartyName: 'ACME Store - Cable' })], {
      allRules: [bakeryFirst, { ...storeRule }],
    });

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      ruleId: storeRule.id,
    });

    expect(preview.shadowed).toBe(1);
    expect(preview.matches.map(match => [match.id, match.wonBy?.id ?? null])).toEqual([
      ['buds', 'rule-top'],
      ['cable', null],
    ]);
  });

  it('is not outranked by a higher rule that only tags: rules add up', async () => {
    const { rulesService } = build([row('buds')], {
      allRules: [{ ...bakeryFirst, result: { tagIds: ['tag-gifts'] } }, { ...storeRule }],
    });

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      ruleId: storeRule.id,
    });

    expect(preview.shadowed).toBe(0);
    expect(preview.matches[0].wonBy).toBeNull();
  });

  it('applies only what no higher rule sets: the category stays with the rule above, the tags are added', async () => {
    const below = {
      ...storeRule,
      result: { categoryId: 'cat-electronics', tagIds: ['tag-gadgets'] },
    } as unknown as CategorizationRule;
    const { rulesService, transactions } = build(
      [row('buds'), row('cable', { counterpartyName: 'ACME Store - Cable' })],
      { allRules: [bakeryFirst, below], tags: ['tag-gadgets'] },
    );

    const result = await rulesService.applyRuleToExisting({
      rule: below,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 1, skippedManual: 1, tagged: 2, moved: 0, commented: 0, renamed: 0, excluded: 0 });
    expect((transactions.update.mock.calls[0] as unknown as [{ id: { value: string[] } }])[0].id.value).toEqual([
      'cable',
    ]);
  });

  it('ignores a paused rule above, and ranks nothing above a rule not saved yet', async () => {
    const { rulesService } = build([row('buds')], {
      allRules: [{ ...bakeryFirst, isActive: false }, { ...storeRule }],
    });

    const saved = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      ruleId: storeRule.id,
    });
    const draft = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
    });

    expect(saved.shadowed).toBe(0);
    expect(draft.shadowed).toBe(0);
  });

  it('matches on direction and account, and says which a row is', async () => {
    const { rulesService } = build([
      row('spent', { transactionType: TransactionType.EXPENSE, walletId: 'wallet-card' }),
      row('refund', { transactionType: TransactionType.INCOME, walletId: 'wallet-card' }),
      row('cash', { transactionType: TransactionType.EXPENSE, walletId: 'wallet-cash' }),
    ]);

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: [
        { field: 'direction', operator: 'equals', value: 'expense' },
        { field: 'wallet', operator: 'equals', value: 'wallet-card' },
      ],
    });

    expect(preview.matches.map(match => [match.id, match.direction])).toEqual([['spent', 'expense']]);
  });
});

describe('applying a rule to existing rows', () => {
  it('adds its tags to every match, filed by hand or not, and the category only where nobody decided', async () => {
    const taggingRule = {
      ...storeRule,
      result: { categoryId: 'cat-electronics', tagIds: ['tag-gadgets', 'tag-deleted'] },
    } as unknown as CategorizationRule;
    const { rulesService, transactions, manager } = build(
      [
        row('open'),
        row('picked', { categoryId: 'cat-food', categorySource: TransactionCategorySource.MANUAL }),
        row('other', { counterpartyName: 'Corner Bakery' }),
      ],
      { tags: ['tag-gadgets'] },
    );

    const result = await rulesService.applyRuleToExisting({
      rule: taggingRule,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 1, skippedManual: 1, tagged: 2, moved: 0, commented: 0, renamed: 0, excluded: 0 });
    expect((transactions.update.mock.calls[0] as unknown as [{ id: { value: string[] } }])[0].id.value).toEqual([
      'open',
    ]);
    // Added with ON CONFLICT DO NOTHING, never assigned: a deleted tag is dropped.
    const [sql, params] = manager.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('ON CONFLICT DO NOTHING');
    expect(params).toEqual([WORKSPACE, ['open', 'picked'], ['tag-gadgets']]);
  });

  it('tags without a category leaves every category as it was', async () => {
    const tagOnly = { ...storeRule, result: { tagIds: ['tag-gadgets'] } } as unknown as CategorizationRule;
    const { rulesService, transactions } = build([row('open')], { tags: ['tag-gadgets'] });

    const result = await rulesService.applyRuleToExisting({
      rule: tagOnly,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 0, skippedManual: 0, tagged: 1, moved: 0, commented: 0, renamed: 0, excluded: 0 });
    expect(transactions.update).not.toHaveBeenCalled();
  });

  it('files only undecided matches and keeps what a person or a rule chose', async () => {
    const { rulesService, transactions, rules, audit } = build([
      row('open'),
      row('guessed', { categoryId: 'cat-food', categorySource: TransactionCategorySource.HISTORY }),
      row('picked', { categoryId: 'cat-food', categorySource: TransactionCategorySource.MANUAL }),
      row('ruled', { categoryId: 'cat-food', categorySource: TransactionCategorySource.RULE }),
      row('other', { counterpartyName: 'Corner Bakery' }),
    ]);

    const result = await rulesService.applyRuleToExisting({
      rule: storeRule,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 2, skippedManual: 2, tagged: 0, moved: 0, commented: 0, renamed: 0, excluded: 0 });
    const [where, values] = transactions.update.mock.calls[0] as unknown as [
      { id: { value: string[] }; workspaceId: string },
      Record<string, unknown>,
    ];
    expect(where.id.value).toEqual(['open', 'guessed']);
    expect(where.workspaceId).toBe(WORKSPACE);
    expect(values).toEqual({
      categoryId: 'cat-electronics',
      categorySource: TransactionCategorySource.RULE,
      categoryReason: storeRule.name,
    });
    expect(audit.createBatchEvents.mock.calls[0][0]).toHaveLength(2);
    const [counted, counter] = rules.update.mock.calls[0] as unknown as [
      { id: { value: string[] }; workspaceId: string },
      Record<string, unknown>,
    ];
    expect(counted.id.value).toEqual([storeRule.id]);
    expect(counted.workspaceId).toBe(WORKSPACE);
    expect(counter).toEqual(expect.objectContaining({ lastMatchedAt: expect.any(Date) }));
  });

  it('goes through every row of the workspace, a page at a time', async () => {
    const first = Array.from({ length: 1000 }, (_, index) => row(`a-${index}`));
    const { rulesService, query, transactions } = build([]);
    query.getMany.mockResolvedValueOnce(first).mockResolvedValueOnce([row('b-last')]);

    const result = await rulesService.applyRuleToExisting({
      rule: storeRule,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result.applied).toBe(1001);
    expect(transactions.update).toHaveBeenCalledTimes(2);
    // The second page starts after the last row of the first.
    expect(query.andWhere).toHaveBeenCalledWith('transaction.id > :after', { after: 'a-999' });
  });

  it('leaves a row on a filed tax return as it is, and has the tax of the others looked at again', async () => {
    const { rulesService, transactions, tax } = build([
      row('open'),
      row('filed', { taxLocked: true }),
    ]);

    const result = await rulesService.applyRuleToExisting({
      rule: storeRule,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 1, skippedManual: 1, tagged: 0, moved: 0, commented: 0, renamed: 0, excluded: 0 });
    expect((transactions.update.mock.calls[0] as unknown as [{ id: { value: string[] } }])[0].id.value).toEqual([
      'open',
    ]);
    expect(tax.reassess).toHaveBeenCalledWith(WORKSPACE, { ids: ['open'] });
  });

  it('leaves the category a person approved in Review, and files an approved row with none', async () => {
    const { rulesService, transactions } = build([
      row('approved-suggested', {
        isVerified: true,
        categoryId: 'cat-history',
        categorySource: TransactionCategorySource.HISTORY,
      }),
      row('approved-empty', { isVerified: true }),
      row('approved-uncategorized', {
        isVerified: true,
        categoryId: 'cat-uncategorized',
        categorySource: TransactionCategorySource.DEFAULT,
      }),
    ]);

    const result = await rulesService.applyRuleToExisting({
      rule: storeRule,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result.applied).toBe(2);
    expect((transactions.update.mock.calls[0] as unknown as [{ id: { value: string[] } }])[0].id.value).toEqual([
      'approved-empty',
      'approved-uncategorized',
    ]);
  });

  it('counts in the preview only what applying would change', async () => {
    const { rulesService } = build([
      row('approved-suggested', {
        isVerified: true,
        categoryId: 'cat-history',
        categorySource: TransactionCategorySource.HISTORY,
      }),
      row('filed', { taxLocked: true }),
      row('open'),
    ]);

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      matchMode: storeRule.matchMode,
    });

    expect(preview.overridable).toBe(1);
  });

  it("never touches another member's private row", async () => {
    const { rulesService, transactions } = build([
      row('theirs', { isPrivate: true, ownerMemberId: PARTNER }),
    ]);

    const result = await rulesService.applyRuleToExisting({
      rule: storeRule,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 0, skippedManual: 0, tagged: 0, moved: 0, commented: 0, renamed: 0, excluded: 0 });
    expect(transactions.update).not.toHaveBeenCalled();
  });
});

describe('a rule ranked above the rule that filed a row (#1814)', () => {
  // Ranked below the ACME rule: it files every card payment under groceries.
  const cardRule = {
    id: 'rule-card',
    workspaceId: WORKSPACE,
    name: 'Card payments are groceries',
    conditions: [{ field: 'payment_purpose', operator: 'contains', value: 'card payment' }],
    result: { categoryId: 'cat-groceries' },
    isActive: true,
  };
  const byCard = (id: string, overrides: Partial<Transaction> = {}) =>
    row(id, { categoryId: 'cat-groceries', categorySource: TransactionCategorySource.RULE, ...overrides });
  const apply = (rulesService: RuleApplicationService) =>
    rulesService.applyRuleToExisting({ rule: storeRule, userId: 'user-1', viewerMemberId: ME });
  const refiledIds = (transactions: { update: { mock: { calls: unknown[][] } } }) =>
    (transactions.update.mock.calls[0] as unknown as [{ id: { value: string[] } }] | undefined)?.[0].id.value ?? [];

  it('refiles what the lower rule filed, approved in Review or not, and counts it in the preview', async () => {
    const { rulesService, transactions } = build([byCard('open'), byCard('approved', { isVerified: true })], {
      allRules: [storeRule, cardRule],
    });

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      ruleId: storeRule.id,
    });
    const result = await apply(rulesService);

    expect(preview.overridable).toBe(2);
    expect(result.applied).toBe(2);
    expect(refiledIds(transactions)).toEqual(['open', 'approved']);
  });

  it('leaves a row filed by hand, a private one and one on a filed tax return (must fail)', async () => {
    const { rulesService, transactions } = build(
      [
        row('picked', { categoryId: 'cat-groceries', categorySource: TransactionCategorySource.MANUAL }),
        byCard('private', { isPrivate: true, ownerMemberId: ME }),
        byCard('filed', { taxLocked: true }),
      ],
      { allRules: [storeRule, cardRule] },
    );

    expect((await apply(rulesService)).applied).toBe(0);
    expect(transactions.update).not.toHaveBeenCalled();
  });

  it('leaves a category no rule here sets: a rule since deleted, or a budget a subscription paid from', async () => {
    const { rulesService } = build(
      [
        byCard('gone'),
        row('budget', {
          categoryId: 'cat-streaming',
          categorySource: TransactionCategorySource.RULE,
          categoryReason: 'Streaming budget',
          isVerified: true,
        }),
      ],
      { allRules: [storeRule] },
    );

    expect((await apply(rulesService)).applied).toBe(0);
  });

  it('writes nothing on its own rows applied again, and the preview offers nothing', async () => {
    const own = (id: string) =>
      row(id, {
        categoryId: 'cat-electronics',
        categorySource: TransactionCategorySource.RULE,
        categoryReason: storeRule.name,
      });
    const { rulesService, transactions, audit, tax } = build([own('a'), own('b')], {
      allRules: [storeRule, cardRule],
    });

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      ruleId: storeRule.id,
    });
    const result = await apply(rulesService);

    expect(preview.overridable).toBe(0);
    expect(result.applied).toBe(0);
    expect(transactions.update).not.toHaveBeenCalled();
    expect(tax.reassess).not.toHaveBeenCalled();
    expect(audit.createBatchEvents.mock.calls.flat(2)).toHaveLength(0);
  });

  it('counts in the preview of the lower rule none of the rows a rule above filed, as its apply does', async () => {
    const { rulesService } = build([row('buds', { categoryId: 'cat-electronics', categorySource: TransactionCategorySource.RULE })], {
      allRules: [storeRule, cardRule],
    });

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: cardRule.conditions,
      ruleId: cardRule.id,
    });
    const result = await rulesService.applyRuleToExisting({
      rule: cardRule as unknown as CategorizationRule,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(preview.shadowed).toBe(1);
    expect(preview.overridable).toBe(0);
    expect(result.applied).toBe(0);
  });

  it('refiles what a lower rule on a tag filed: the rows\' tags are read for the rules below too', async () => {
    const tagged = 'tag-weekly-shop';
    const byTag = {
      id: 'rule-tag',
      workspaceId: WORKSPACE,
      name: 'Weekly shop is groceries',
      conditions: [{ field: 'tags', operator: 'equals', value: tagged }],
      result: { categoryId: 'cat-groceries' },
      isActive: true,
    };
    const { rulesService, transactions, manager } = build([byCard('shop')], {
      allRules: [storeRule, byTag],
    });
    manager.query.mockResolvedValue([{ transaction_id: 'shop', tag_id: tagged }] as never);

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      ruleId: storeRule.id,
    });
    const result = await apply(rulesService);

    expect(preview.overridable).toBe(1);
    expect(result.applied).toBe(1);
    expect(refiledIds(transactions)).toEqual(['shop']);
  });

  it('refiles what a lower rule filed reading a payee another lower rule set: they run as a chain', async () => {
    const payee = 'payee-acme';
    const names = {
      id: 'rule-name',
      workspaceId: WORKSPACE,
      name: 'ACME is the ACME payee',
      conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'acme' }],
      result: { payeeId: payee },
      isActive: true,
    };
    const byPayee = {
      id: 'rule-payee',
      workspaceId: WORKSPACE,
      name: 'The ACME payee is groceries',
      conditions: [{ field: 'payee', operator: 'equals', value: payee }],
      result: { categoryId: 'cat-groceries' },
      isActive: true,
    };
    const { rulesService, transactions } = build([byCard('chained', { payeeId: payee, payeeSource: 'rule' })], {
      allRules: [storeRule, names, byPayee],
    });

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      ruleId: storeRule.id,
    });
    const result = await apply(rulesService);

    expect(preview.overridable).toBe(1);
    expect(result.applied).toBe(1);
    expect(refiledIds(transactions)).toEqual(['chained']);
  });

  it("counts in the preview what the draft's category would refile, not the saved one's", async () => {
    const { rulesService } = build([byCard('filed')], { allRules: [storeRule, cardRule] });
    const previewWith = (input: { ruleId?: string; categoryId?: string }) =>
      rulesService.previewRule({
        workspaceId: WORKSPACE,
        viewerMemberId: ME,
        conditions: storeRule.conditions,
        ...input,
      });

    // A new rule setting the category the lower rule already gave the row: nothing to refile.
    expect((await previewWith({ categoryId: 'cat-groceries' })).overridable).toBe(0);
    // The saved rule edited to that category: the same.
    expect((await previewWith({ ruleId: storeRule.id, categoryId: 'cat-groceries' })).overridable).toBe(0);
    // Saved as it is, it would refile the row.
    expect((await previewWith({ ruleId: storeRule.id })).overridable).toBe(1);
  });
});

describe('a rule that names an account', () => {
  const toCash = {
    ...storeRule,
    result: { walletId: 'wallet-cash' },
  } as unknown as CategorizationRule;
  const rows = () => [
    row('elsewhere', { walletId: 'wallet-card' }),
    row('nowhere', { walletId: null }),
    row('there', { walletId: 'wallet-cash' }),
    row('transfer', { walletId: 'wallet-card', transferPairId: 'pair-1' }),
    row('other', { counterpartyName: 'Corner Bakery', walletId: 'wallet-card' }),
  ];

  it('says in the preview how many matches would move', async () => {
    const { rulesService } = build(rows());

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
      walletId: 'wallet-cash',
    });

    expect(preview.matchedTransactions).toBe(4);
    expect(preview.movable).toBe(2);
  });

  it('moves nothing in the preview of a rule that names no account', async () => {
    const { rulesService } = build(rows());

    const preview = await rulesService.previewRule({
      workspaceId: WORKSPACE,
      viewerMemberId: ME,
      conditions: storeRule.conditions,
    });

    expect(preview.movable).toBe(0);
  });

  it('moves its matches there, but not a leg of a transfer, and says what moved', async () => {
    const { rulesService, transactions, audit } = build(rows());

    const result = await rulesService.applyRuleToExisting({
      rule: toCash,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 0, skippedManual: 0, tagged: 0, moved: 2, commented: 0, renamed: 0, excluded: 0 });
    const [where, values] = transactions.update.mock.calls[0] as unknown as [
      { id: { value: string[] }; workspaceId: string },
      Record<string, unknown>,
    ];
    expect(where.id.value).toEqual(['elsewhere', 'nowhere']);
    expect(where.workspaceId).toBe(WORKSPACE);
    expect(values).toEqual({ walletId: 'wallet-cash' });
    const events = audit.createBatchEvents.mock.calls[0][0] as Array<{
      entityId: string;
      diff: { before: unknown; after: unknown };
    }>;
    expect(events.map(event => event.entityId)).toEqual(['elsewhere', 'nowhere']);
    expect(events[0].diff).toEqual({
      before: { walletId: 'wallet-card' },
      after: { walletId: 'wallet-cash' },
    });
  });
});

describe('a rule that writes a comment and gives a payee', () => {
  const commenting = {
    ...storeRule,
    result: { comment: 'Gadgets for the office', payeeId: 'payee-acme' },
  } as unknown as CategorizationRule;

  it('writes the comment only where there is none, and the payee never over one picked by hand', async () => {
    const { rulesService, transactions, tax, audit } = build([
      row('bare'),
      row('commented', { comments: 'my own comment' }),
      row('picked', { payeeId: 'payee-other', payeeSource: 'manual' }),
      row('there', { payeeId: 'payee-acme', comments: 'kept' }),
      row('other', { counterpartyName: 'Corner Bakery' }),
    ]);

    const result = await rulesService.applyRuleToExisting({
      rule: commenting,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({ applied: 0, skippedManual: 0, tagged: 0, moved: 0, commented: 2, renamed: 2, excluded: 0 });
    const writes = (transactions.update.mock.calls as unknown as Array<
      [{ id: { value: string[] } }, Record<string, unknown>]
    >).map(([where, values]) => [where.id.value, values]);
    expect(writes).toEqual([
      [['bare', 'picked'], { comments: 'Gadgets for the office' }],
      [['bare', 'commented'], { payeeId: 'payee-acme', payeeSource: 'rule' }],
    ]);
    // The payee decides the reverse charge.
    expect(tax.reassess).toHaveBeenCalledWith(WORKSPACE, { ids: ['bare', 'commented'] });
    const events = audit.createBatchEvents.mock.calls[0][0] as Array<{
      entityId: string;
      diff: { before: Record<string, unknown>; after: Record<string, unknown> };
    }>;
    expect(events.map(event => event.entityId)).toEqual(['bare', 'commented', 'picked']);
    expect(events[1].diff).toEqual({
      before: { payeeId: undefined },
      after: { payeeId: 'payee-acme' },
    });
  });
});

describe('rules on a receipt or an invoice', () => {
  const suggest = (service: ClassificationService) =>
    service.suggestForPayee({
      workspaceId: WORKSPACE,
      userId: 'user-1',
      counterpartyName: STORE,
      transactionType: TransactionType.EXPENSE,
      amount: 25,
    });

  it('applies a rule and counts the match', async () => {
    const { service, rules } = build([], { rules: [storeRule] });

    await expect(suggest(service)).resolves.toEqual({
      categoryId: 'cat-electronics',
      source: TransactionCategorySource.RULE,
      reason: storeRule.name,
    });
    expect(rules.update).toHaveBeenCalledTimes(1);
  });

  it('looks past a rule that only tags to the one below that sets a category', async () => {
    const tagsOnly = { ...storeRule, id: 'rule-tags', name: 'ACME is tagged', result: { tagIds: ['tag-gadgets'] } };
    const { service } = build([], { rules: [tagsOnly, storeRule] });

    await expect(suggest(service)).resolves.toEqual({
      categoryId: 'cat-electronics',
      source: TransactionCategorySource.RULE,
      reason: storeRule.name,
    });
  });

  it("passes over a rule naming another workspace's category", async () => {
    const { service, rules } = build([], { rules: [storeRule], ownsRefs: false });
    vi
      .spyOn(service as unknown as { matchByPayeeHistory: () => unknown }, 'matchByPayeeHistory')
      .mockResolvedValue(undefined);

    await expect(suggest(service)).resolves.toBeNull();
    expect(rules.update).not.toHaveBeenCalled();
  });
});

describe('a rule that leaves rows out of budgets', () => {
  const leaving = {
    ...storeRule,
    result: { excludeFromBudgets: true },
  } as unknown as CategorizationRule;

  it('leaves out every match still counted, and keeps what each was for an undo', async () => {
    const { rulesService, transactions, audit } = build([
      row('counted'),
      row('already', { excludedFromBudgets: true }),
      row('other', { counterpartyName: 'Corner Bakery' }),
    ]);

    const result = await rulesService.applyRuleToExisting({
      rule: leaving,
      userId: 'user-1',
      viewerMemberId: ME,
    });

    expect(result).toEqual({
      applied: 0,
      skippedManual: 0,
      tagged: 0,
      moved: 0,
      commented: 0,
      renamed: 0,
      excluded: 1,
    });
    const [[where, values]] = transactions.update.mock.calls as unknown as Array<
      [{ id: { value: string[] }; workspaceId: string }, Record<string, unknown>]
    >;
    expect(where.id.value).toEqual(['counted']);
    expect(where.workspaceId).toBe(WORKSPACE);
    expect(values).toEqual({ excludedFromBudgets: true });
    const events = audit.createBatchEvents.mock.calls[0][0] as Array<{
      entityId: string;
      diff: { before: unknown; after: unknown };
    }>;
    expect(events.map(event => event.entityId)).toEqual(['counted']);
    expect(events[0].diff).toEqual({
      before: { excludedFromBudgets: false },
      after: { excludedFromBudgets: true },
    });
  });

  it('is something to apply even with nothing else set', async () => {
    const { hasApplicableAction } = await import(
      '@/modules/classification/helpers/rule-validation'
    );

    expect(hasApplicableAction({ excludeFromBudgets: true })).toBe(true);
    expect(hasApplicableAction({ notify: { memberId: null } })).toBe(false);
  });
});
