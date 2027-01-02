import { StatementStatus } from '@/entities/statement.entity';
import { StatementRowsService } from '@/modules/statements/statement-rows.service';

vi.mock('@/modules/statements/statement-access', () => ({
  ensureCanModifyStatement: vi.fn(async () => undefined),
}));

/**
 * A statement with no balances, held because the parse could not read rows;
 * `parsedRows` is how many the parse kept, before any was added by hand.
 */
const heldStatement = (
  droppedRows: number,
  { parsedRows = 0, reason = 'unreadable date' }: { parsedRows?: number; reason?: string } = {},
) => ({
  id: 'st-1',
  workspaceId: 'ws-1',
  userId: 'u-1',
  status: StatementStatus.NEEDS_REVIEW,
  balanceStart: null,
  balanceEnd: null,
  parsingDetails: {
    validation: { passed: false, reasonCodes: ['rows_dropped'] },
    transactionsFound: parsedRows,
    droppedSamples: Array.from({ length: droppedRows }, (_, index) => ({
      reason,
      transaction: { description: `Row ${index}` },
    })),
  },
});

const service = (statement: ReturnType<typeof heldStatement>, rowCount: number, duplicates = 0) => {
  const statements = { update: vi.fn(async () => undefined) };
  const rows = Array.from({ length: rowCount }, (_, index) => ({
    id: `tx-${index}`,
    debit: '10.00',
    credit: null,
    currency: 'EUR',
    isDuplicate: index < duplicates,
  }));
  return {
    statements,
    rows: new StatementRowsService(
      statements as never,
      { find: vi.fn(async () => rows) } as never,
      {} as never,
      { findOne: vi.fn(async () => statement) } as never,
    ),
  };
};

const noAmount = 'no debit/credit amount';

describe('StatementRowsService recheck', () => {
  it('leaves a row the bank has not booked out of the balances (#1821)', async () => {
    const statement = {
      ...heldStatement(0),
      balanceStart: '100.00',
      balanceEnd: '90.00',
      parsingDetails: { validation: { passed: false, reasonCodes: ['balance_mismatch'] } },
    };
    const stored = [
      { id: 'booked', debit: '10.00', credit: null, currency: 'EUR', isDuplicate: false, isPending: false },
      { id: 'pending', debit: '25.00', credit: null, currency: 'EUR', isDuplicate: false, isPending: true },
    ];
    const rows = new StatementRowsService(
      { update: vi.fn(async () => undefined) } as never,
      { find: vi.fn(async () => stored) } as never,
      {} as never,
      { findOne: vi.fn(async () => statement) } as never,
    );

    expect(await rows.recheck('st-1', 'u-1', 'ws-1')).toMatchObject({
      status: StatementStatus.COMPLETED,
      passed: true,
    });
  });

  it('keeps a statement held for unread rows held when one row is fixed', async () => {
    const { rows, statements } = service(heldStatement(8), 2);

    const result = await rows.recheck('st-1', 'u-1', 'ws-1');

    expect(result).toMatchObject({ status: StatementStatus.NEEDS_REVIEW, passed: false });
    expect(result.reasonCodes).toContain('rows_dropped');
    expect(statements.update).toHaveBeenCalledWith(
      { id: 'st-1', workspaceId: 'ws-1' },
      expect.objectContaining({ status: StatementStatus.NEEDS_REVIEW }),
    );
  });

  it("keeps a scan's reading notes when a row is edited, and drops stale warnings", async () => {
    const statement = heldStatement(0, { parsedRows: 1 });
    const note = 'scan_pages_not_read:5:8';
    Object.assign(statement.parsingDetails, { warnings: [note, 'stale balance warning'] });
    const { rows, statements } = service(statement, 1);

    await rows.recheck('st-1', 'u-1', 'ws-1');

    expect(statements.update).toHaveBeenCalledWith(
      { id: 'st-1', workspaceId: 'ws-1' },
      expect.objectContaining({
        parsingDetails: expect.objectContaining({ warnings: [note] }),
      }),
    );
  });

  it('completes it once the rows added by hand outweigh the unread ones', async () => {
    const { rows } = service(heldStatement(1, { parsedRows: 8 }), 9);

    expect(await rows.recheck('st-1', 'u-1', 'ws-1')).toMatchObject({
      status: StatementStatus.COMPLETED,
      passed: true,
    });
  });

  it('keeps it held for a lost row with money until a row is added back (#636)', async () => {
    const { rows } = service(heldStatement(1, { parsedRows: 9 }), 9);

    expect(await rows.recheck('st-1', 'u-1', 'ws-1')).toMatchObject({
      status: StatementStatus.NEEDS_REVIEW,
      passed: false,
    });
  });

  it('counts the rows as the parse did: half dropped does not hold', async () => {
    // Rows without money: only the share dropped can hold.
    const { rows } = service(heldStatement(5, { reason: noAmount }), 5);

    expect(await rows.recheck('st-1', 'u-1', 'ws-1')).toMatchObject({ passed: true });
  });

  it('counts flagged duplicates among the kept rows, as the parse does', async () => {
    // 4 of 10 dropped (under half); 3 of the 6 kept are duplicates of an earlier upload.
    const { rows } = service(heldStatement(4, { reason: noAmount }), 6, 3);

    const result = await rows.recheck('st-1', 'u-1', 'ws-1');

    expect(result.reasonCodes).not.toContain('rows_dropped');
    expect(result.passed).toBe(true);
  });

  it('never says no row was kept when the kept ones are all duplicates', async () => {
    const { rows } = service(heldStatement(1), 3, 3);

    expect((await rows.recheck('st-1', 'u-1', 'ws-1')).reasonCodes).not.toContain('no_rows_kept');
  });

  it('releases a file held for not saying money in or out once a row is money out (#1133)', async () => {
    const held = {
      ...heldStatement(0, { parsedRows: 2 }),
      parsingDetails: {
        validation: { passed: false, reasonCodes: ['amount_sides'] },
        checks: [{ code: 'amount_sides', passed: false }],
        transactionsFound: 2,
      },
    };
    const { rows, statements } = service(held as never, 2);

    expect(await rows.recheck('st-1', 'u-1', 'ws-1')).toMatchObject({
      status: StatementStatus.COMPLETED,
      passed: true,
    });
    expect(statements.update).toHaveBeenCalledWith(
      { id: 'st-1', workspaceId: 'ws-1' },
      expect.objectContaining({
        parsingDetails: expect.objectContaining({ checks: [{ code: 'amount_sides', passed: true }] }),
      }),
    );
  });

  describe('answering the decimal mark question with the mark already used (#1139)', () => {
    const asked = (mark: string) => ({
      ...heldStatement(0, { parsedRows: 2 }),
      parsingDetails: {
        validation: { passed: false, reasonCodes: ['decimal_mark'] },
        checks: [{ code: 'decimal_mark', passed: false, detail: { example: '1,500', mark } }],
        transactionsFound: 2,
      },
    });

    it('records the answer and releases the statement, without a new reading', async () => {
      const { rows, statements } = service(asked('.') as never, 2);
      const answered = await rows.answerDecimalMark('st-1', 'u-1', 'ws-1', '.');
      expect(answered).not.toBeNull();
      expect(statements.update).toHaveBeenCalledWith(
        { id: 'st-1', workspaceId: 'ws-1' },
        expect.objectContaining({
          status: StatementStatus.COMPLETED,
          parsingDetails: expect.objectContaining({
            decimalMark: '.',
            checks: [expect.objectContaining({ code: 'decimal_mark', passed: true })],
          }),
        }),
      );
    });

    it('leaves another mark to a new reading', async () => {
      const { rows, statements } = service(asked('.') as never, 2);
      expect(await rows.answerDecimalMark('st-1', 'u-1', 'ws-1', ',')).toBeNull();
      expect(statements.update).not.toHaveBeenCalled();
    });

    it('leaves a statement that was never asked to a new reading', async () => {
      const { rows } = service(heldStatement(0, { parsedRows: 2 }), 2);
      expect(await rows.answerDecimalMark('st-1', 'u-1', 'ws-1', '.')).toBeNull();
    });
  });

  describe('the currency warning (#675)', () => {
    const inAccount = (accountCurrency: string) => {
      const statement = {
        ...heldStatement(0, { parsedRows: 1 }),
        currency: 'USD',
        walletId: 'wallet-1',
        parsingDetails: { transactionsFound: 1, warnings: [] as string[] },
      };
      const { rows, statements } = service(statement as never, 1);
      (statements as unknown as { manager: unknown }).manager = {
        findOne: vi.fn(async () => ({ currency: accountCurrency })),
      };
      return { rows, statements };
    };
    const written = (statements: { update: ReturnType<typeof vi.fn> }) =>
      (statements.update.mock.calls[0][1] as { parsingDetails: { warnings: string[] } }).parsingDetails.warnings;

    it('is said again after a recheck, naming both currencies', async () => {
      const { rows, statements } = inAccount('EUR');
      await rows.recheck('st-1', 'u-1', 'ws-1');
      expect(written(statements)).toEqual([expect.stringMatching(/statement is in USD, but its account is in EUR/)]);
    });

    it('is not said when the account is in the statement currency', async () => {
      const { rows, statements } = inAccount('USD');
      await rows.recheck('st-1', 'u-1', 'ws-1');
      expect(written(statements)).toEqual([]);
    });
  });
});
