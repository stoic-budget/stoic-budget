import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { McpTool, McpToolContext } from '@/modules/mcp/mcp-tool';
import { moneyTools } from '@/modules/mcp/tools/money.tools';
import { planningTools } from '@/modules/mcp/tools/planning.tools';
import { receiptTools } from '@/modules/mcp/tools/receipts.tools';
import { reviewTools } from '@/modules/mcp/tools/review.tools';
import { statementTools } from '@/modules/mcp/tools/statements.tools';
import { taxTools } from '@/modules/mcp/tools/tax.tools';
import { transactionTools } from '@/modules/mcp/tools/transactions.tools';
import { BadRequestException, ConflictException } from '@nestjs/common';

// The uploads directory is read when the file helpers load, so it is fixed before any import.
vi.mock('@/common/utils/uploads.util', async () => {
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { mkdirSync } = await import('node:fs');
  const dir = join(tmpdir(), 'mcp-tools-spec');
  mkdirSync(dir, { recursive: true });
  const actual = await vi.importActual<typeof import('@/common/utils/uploads.util')>(
    '@/common/utils/uploads.util',
  );
  return {
    resolveUploadsDir: () => dir,
    resolveInUploadsDir: (candidate: string, root: string = dir) =>
      actual.resolveInUploadsDir(candidate, root),
  };
});
const uploadsDir = path.join(os.tmpdir(), 'mcp-tools-spec');

const ctx = {
  user: { id: 'user-1', locale: 'de' },
  workspaceId: 'ws-1',
  memberId: 'member-1',
  subject: {},
  auditActor: { actorType: 'integration', actorLabel: 'key' },
} as unknown as McpToolContext;

/** Stands in for the confirm step: the preview skipped the last id, the rest is applied. */
const bulk = {
  confirm: {
    run: vi.fn(async (_ctx: McpToolContext, call: { apply(ids: string[]): Promise<number>; args: Record<string, unknown> }) => {
      const ids = (call.args.transactionIds ?? call.args.ids) as string[];
      return { status: 'applied', rows: await call.apply(ids.slice(0, -1)) };
    }),
  },
  planner: { plan: vi.fn() },
};

const tool = (tools: McpTool[], name: string): McpTool => {
  const found = tools.find(candidate => candidate.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};

afterAll(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));

describe('transaction tools', () => {
  const transactions = { update: vi.fn(), bulkUpdate: vi.fn(), findAll: vi.fn() };
  const rowBudgets = {
    withBudgets: vi.fn(async (_workspaceId: string, rows: Array<{ id: string }>) =>
      rows.map(row => ({ ...row, budget: { state: 'out' } })),
    ),
  };
  const tools = transactionTools(transactions as never, bulk as never, rowBudgets as never);

  beforeEach(() => {
    vi.clearAllMocks();
    transactions.findAll.mockResolvedValue({ data: [], total: 0, page: 1, limit: 50 });
  });

  it("lists each row with where it stands with the workspace's budgets", async () => {
    transactions.findAll.mockResolvedValue({ data: [{ id: 'tx-1' }], total: 1, page: 1, limit: 50 });

    const result = await tool(tools, 'list_transactions').run(ctx, {});

    expect(rowBudgets.withBudgets).toHaveBeenCalledWith('ws-1', [{ id: 'tx-1' }], ctx.subject);
    expect(result).toEqual({ data: [{ id: 'tx-1', budget: { state: 'out' } }], total: 1, page: 1, limit: 50 });
  });

  it('updates one transaction as the caller, seeing it as their member', async () => {
    transactions.update.mockResolvedValue({
      id: 't1',
      isPrivate: true,
      ownerMemberId: 'member-2',
      counterpartyName: 'Jeweller',
    });

    const result = await tool(tools, 'update_transaction').run(ctx, {
      id: 't1',
      comments: 'lunch',
      categoryId: null,
    });

    expect(transactions.update).toHaveBeenCalledWith(
      't1',
      'ws-1',
      'user-1',
      { comments: 'lunch', categoryId: null },
      null,
      'member-1',
    );
    // Someone else's private row comes back as the list shows it.
    expect(result).toMatchObject({ id: 't1', counterpartyName: '—' });
  });

  it('puts the previewed transactions into one category through the confirm step', async () => {
    transactions.bulkUpdate.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

    const result = await tool(tools, 'set_transactions_category').run(ctx, {
      transactionIds: ['a', 'b', 'c'],
      categoryId: 'c1',
      confirmToken: 'token',
    });

    const call = bulk.confirm.run.mock.calls[0][1];
    expect(call).toMatchObject({
      tool: 'set_transactions_category',
      args: { transactionIds: ['a', 'b', 'c'], categoryId: 'c1' },
      confirmToken: 'token',
    });
    expect(call.args).not.toHaveProperty('confirmToken');
    await call.plan();
    expect(bulk.planner.plan).toHaveBeenCalledWith(ctx, ['a', 'b', 'c'], { categoryId: 'c1' });
    // Only the rows the preview showed are written.
    expect(transactions.bulkUpdate).toHaveBeenCalledWith(
      'ws-1',
      'user-1',
      [
        { id: 'a', updates: { categoryId: 'c1' } },
        { id: 'b', updates: { categoryId: 'c1' } },
      ],
      'member-1',
    );
    expect(result).toEqual({ status: 'applied', rows: 2 });
  });

  it('lists with day filters turned into dates and the default page size', async () => {
    await tool(tools, 'list_transactions').run(ctx, { dateFrom: '2026-01-01', type: 'expense' });

    expect(transactions.findAll).toHaveBeenCalledWith(
      'ws-1',
      expect.objectContaining({
        dateFrom: new Date('2026-01-01'),
        type: 'expense',
        page: 1,
        limit: 50,
      }),
      'member-1',
    );
  });

  it('passes the search filters through to the list', async () => {
    const tagId = '7d0f3a52-1c4e-4b8a-9f00-2a6c1b9d4e11';
    await tool(tools, 'list_transactions').run(ctx, {
      q: ' ACME ',
      amountMin: 5,
      amountMax: 50,
      tagIds: [tagId],
      categoryIds: [tagId],
      uncategorized: true,
      untagged: false,
      noPayee: true,
    });

    expect(transactions.findAll).toHaveBeenLastCalledWith(
      'ws-1',
      expect.objectContaining({
        q: 'ACME',
        amountMin: 5,
        amountMax: 50,
        tagIds: [tagId],
        categoryIds: [tagId],
        uncategorized: true,
        untagged: false,
        noPayee: true,
      }),
      'member-1',
    );
  });
});

describe('review tools', () => {
  const review = { counts: vi.fn(), list: vi.fn(), approveTransactions: vi.fn() };
  const tools = reviewTools(review as never, bulk as never);

  beforeEach(() => vi.clearAllMocks());

  it('approves only the previewed rows, with the category asked for', async () => {
    review.approveTransactions.mockResolvedValue({ approved: 1, held: 0 });

    await tool(tools, 'approve_transactions').run(ctx, { ids: ['a', 'b'], categoryId: 'c1' });

    const call = bulk.confirm.run.mock.calls[0][1];
    expect(call).toMatchObject({ tool: 'approve_transactions', confirmToken: undefined });
    await call.plan();
    expect(bulk.planner.plan).toHaveBeenCalledWith(ctx, ['a', 'b'], {
      categoryId: 'c1',
      approve: true,
    });
    expect(review.approveTransactions).toHaveBeenCalledWith('ws-1', 'user-1', 'member-1', ['a'], 'c1');
  });

  it('counts the caller’s own queue when asked for “me”', async () => {
    await tool(tools, 'get_review_counts').run(ctx, { reviewer: 'me' });

    expect(review.counts).toHaveBeenCalledWith('ws-1', {
      kind: 'memberOrShared',
      memberId: 'member-1',
    });
  });

  it('lists the queue as the caller sees it', async () => {
    await tool(tools, 'list_review_inbox').run(ctx, { kind: 'receipt', limit: 10 });

    expect(review.list).toHaveBeenCalledWith('ws-1', { kind: 'receipt', limit: 10 }, 'member-1');
  });
});

describe('receipt tools', () => {
  const receipts = { approve: vi.fn(), findOne: vi.fn(), findAll: vi.fn() };
  const tools = receiptTools(receipts as never);

  it('attaches a receipt to the bank row it names', async () => {
    receipts.findOne.mockResolvedValueOnce({ id: 'r1' });
    receipts.approve.mockResolvedValue({
      receipt: { id: 'r1', status: 'approved' },
      transaction: { id: 't1' },
      attached: true,
    });

    const result = await tool(tools, 'approve_receipt').run(ctx, { id: 'r1', transactionId: 't1' });

    expect(receipts.approve).toHaveBeenCalledWith('r1', 'ws-1', 'user-1', { attachTo: 't1', viewerMemberId: 'member-1' });
    expect(result).toEqual({ receiptId: 'r1', status: 'approved', transactionId: 't1', attached: true });
  });

  it('leaves out the lines read off a photo that nobody confirmed', async () => {
    const receipt = {
      id: 'r1',
      parsedData: {
        vendor: 'ACME Store',
        lineItems: [],
        draftLineItems: [{ description: 'Wireless Buds', amount: 40 }],
      },
    };
    const shown = { id: 'r1', parsedData: { vendor: 'ACME Store', lineItems: [] } };
    receipts.findOne.mockResolvedValue(receipt);
    receipts.findAll.mockResolvedValue({ data: [receipt, { id: 'r2', parsedData: null }], total: 2 });

    expect(await tool(tools, 'get_receipt').run(ctx, { id: 'r1' })).toEqual(shown);
    expect(await tool(tools, 'list_receipts').run(ctx, {})).toEqual({
      data: [shown, { id: 'r2', parsedData: null }],
      total: 2,
    });
  });

  it("answers as get_receipt does when the receipt's row is another member's private row (#1795)", async () => {
    const approved = (attached: boolean) => ({
      receipt: { id: 'r1', status: 'approved' },
      transaction: { id: 'tx-private' },
      attached,
      created: false,
    });
    receipts.findOne.mockResolvedValue(null);

    receipts.approve.mockResolvedValueOnce(approved(false));
    await expect(tool(tools, 'approve_receipt').run(ctx, { id: 'r1' })).rejects.toThrow(
      BadRequestException,
    );
    receipts.approve.mockResolvedValueOnce(approved(true));
    const result = await tool(tools, 'approve_receipt').run(ctx, { id: 'r1' });
    expect(result).toEqual({ receiptId: 'r1', status: 'approved', transactionId: null, attached: true });
    expect(receipts.findOne).toHaveBeenCalledWith('r1', 'ws-1', 'member-1');
  });

  it('answers with the row it just booked, even when get_receipt would not show the receipt (#1795)', async () => {
    // Booking new is a change: "not found" here would invite booking the purchase a second time.
    receipts.findOne.mockResolvedValue(null);
    receipts.approve.mockResolvedValueOnce({
      receipt: { id: 'r1', status: 'approved' },
      transaction: { id: 'tx-new' },
      attached: false,
      created: true,
    });

    const result = await tool(tools, 'approve_receipt').run(ctx, { id: 'r1', transactionId: null });

    expect(result).toEqual({ receiptId: 'r1', status: 'approved', transactionId: 'tx-new', attached: false });
  });

  it('refuses a receipt that is not in the workspace', async () => {
    receipts.findOne.mockResolvedValue(null);

    await expect(tool(tools, 'get_receipt').run(ctx, { id: 'r9' })).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('tax tools', () => {
  const rows = Array.from({ length: 250 }, (_, i) => ({ id: `row-${i}` }));
  const taxPack = { yearReport: vi.fn(async () => ({ year: 2025, rows, categories: [] })) };
  const tools = taxTools({ deadlines: {} as never, taxPack: taxPack as never });

  it('leaves the rows out of the year report unless asked, and caps them', async () => {
    const without = (await tool(tools, 'get_tax_year_report').run(ctx, { year: 2025 })) as {
      rows: unknown[];
    };
    const withRows = (await tool(tools, 'get_tax_year_report').run(ctx, {
      year: 2025,
      includeRows: true,
    })) as { rows: unknown[] };

    expect(taxPack.yearReport).toHaveBeenCalledWith('ws-1', 2025, 'member-1');
    expect(without.rows).toEqual([]);
    expect(withRows.rows).toHaveLength(200);
  });
});

describe('planning and money tools', () => {
  it('reads budgets for the periods around a given day', async () => {
    const budgets = { findAll: vi.fn() };
    const tools = planningTools({
      budgets: budgets as never,
      stoicLedger: {} as never,
      goals: {} as never,
      forecast: {} as never,
    });

    await tool(tools, 'list_budgets').run(ctx, { date: '2026-03-15' });

    const [, at] = budgets.findAll.mock.calls[0];
    expect(at).toBeInstanceOf(Date);
    expect((at as Date).getDate()).toBe(15);
  });

  it('sums receivables when asked for money owed to the workspace', async () => {
    const payables = { getSummary: vi.fn() };
    const tools = moneyTools({
      netWorth: {} as never,
      wallets: {} as never,
      invoices: {} as never,
      invoiceAgeing: {} as never,
      payables: payables as never,
    });

    await tool(tools, 'get_payables_summary').run(ctx, { direction: 'receivable' });

    expect(payables.getSummary).toHaveBeenCalledWith('ws-1', 'receivable');
  });
});

describe('list_statements', () => {
  it('asks for the documents as the member who is calling', async () => {
    const statements = { findAll: vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 }) };
    const tools = statementTools(statements as never, {} as never);

    await tool(tools, 'list_statements').run(ctx, {});

    expect(statements.findAll).toHaveBeenCalledWith('ws-1', expect.objectContaining({ page: 1 }), ctx.memberId);
  });
});

describe('get_statement', () => {
  it('answers a row with no currency in the workspace currency', async () => {
    const answered = { id: 's1', transactions: [{ currency: 'GBP' }] };
    // Only the answering read exists: the plain `findOne` leaves an empty code empty.
    const statements = { findOneForAnswer: vi.fn().mockResolvedValue(answered) };
    const tools = statementTools(statements as never, {} as never);

    const result = (await tool(tools, 'get_statement').run(ctx, { id: 's1' })) as typeof answered;

    expect(statements.findOneForAnswer).toHaveBeenCalledWith('s1', 'ws-1', ctx.memberId);
    expect(result.transactions[0].currency).toBe('GBP');
  });
});

describe('upload tools', () => {
  const statements = { create: vi.fn() };
  const tools = statementTools(statements as never, {} as never);
  const csv = Buffer.from('date,amount,description\n2026-01-02,-5.00,Coffee\n').toString('base64');

  beforeEach(() => vi.clearAllMocks());

  it('writes the file, validates it and creates the statement as the caller', async () => {
    statements.create.mockResolvedValue({ id: 's1', status: 'uploaded', fileName: 'bank.csv' });

    const result = await tool(tools, 'upload_statement').run(ctx, {
      fileName: 'bank.csv',
      fileBase64: csv,
    });

    const [user, workspaceId, file] = statements.create.mock.calls[0];
    expect(user).toBe(ctx.user);
    expect(workspaceId).toBe('ws-1');
    expect(file).toMatchObject({ originalname: 'bank.csv', mimetype: 'text/csv' });
    expect(fs.existsSync(file.path)).toBe(true);
    expect(result).toEqual({ id: 's1', status: 'uploaded', fileName: 'bank.csv' });
  });

  it('removes the file when the statement is refused', async () => {
    statements.create.mockRejectedValue(new ConflictException('duplicate'));

    await expect(
      tool(tools, 'upload_statement').run(ctx, { fileName: 'bank.csv', fileBase64: csv }),
    ).rejects.toThrow(ConflictException);

    const [, , file] = statements.create.mock.calls[0];
    expect(fs.existsSync(file.path)).toBe(false);
  });

  it('refuses content that is not base64', async () => {
    await expect(
      tool(tools, 'upload_statement').run(ctx, { fileName: 'bank.csv', fileBase64: 'not base64!' }),
    ).rejects.toThrow(BadRequestException);
    expect(statements.create).not.toHaveBeenCalled();
  });
});
