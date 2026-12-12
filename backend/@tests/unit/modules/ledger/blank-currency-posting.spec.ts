import { LedgerPostingService } from '@/modules/ledger/ledger-posting.service';
import { LedgerSyncService } from '@/modules/ledger/ledger-sync.service';

const WORKSPACE_CURRENCY = 'EUR';
const BASE = 'USD';
const RATE = 1.25;

/** A one-row expense with the given currency code, booked by a service whose repositories are bare doubles. */
function build(rowCurrency: string) {
  const getRateQuote = vi.fn(async () => ({ rate: RATE }));
  const rates = { getRateQuote, workspaceCurrency: vi.fn(async () => WORKSPACE_CURRENCY) };
  const transactions = { exists: vi.fn(async () => false), query: vi.fn(async () => []) };
  const payables = { query: vi.fn(async () => [{ settles: false }]) };
  const accounts = {
    systemAccountIds: vi.fn(async () => ({})),
    categoryAccountId: vi.fn(async () => 'category'),
    statementCashAccountId: vi.fn(async () => 'cash'),
    walletCashAccountId: vi.fn(async () => 'cash'),
  };
  const service = new LedgerPostingService(
    transactions as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    payables as never,
    accounts as never,
    rates as never,
  );
  const tx = {
    id: 'tx-1',
    workspaceId: 'ws-1',
    transactionType: 'expense',
    amount: '100.00',
    debit: '100.00',
    credit: null,
    currency: rowCurrency,
    transactionDate: new Date('2026-05-02T00:00:00Z'),
    isVerified: true,
    isDuplicate: false,
    isPending: false,
    categoryId: 'cat-1',
    statementId: null,
    walletId: null,
  };
  return { service, tx, getRateQuote };
}

describe('ledger posting of a row with no currency code', () => {
  it('books a blank code in the workspace currency, then converts it to the base', async () => {
    const { service, tx, getRateQuote } = build('  ');

    const plan = await (service as any).planTransaction(tx, BASE);

    expect(plan.skip).toBeUndefined();
    expect(getRateQuote).toHaveBeenCalledWith(
      WORKSPACE_CURRENCY,
      BASE,
      '2026-05-02',
      expect.anything(),
    );
    expect(plan.lines.length).toBeGreaterThan(0);
  });

  it('reads a lowercase code as its capitals', async () => {
    const { service, tx, getRateQuote } = build('gbp');

    await (service as any).planTransaction(tx, BASE);

    expect(getRateQuote).toHaveBeenCalledWith('GBP', BASE, '2026-05-02', expect.anything());
  });
});

describe('ledger base currency suggestion', () => {
  it('counts only rows that carry a currency code', async () => {
    const query = vi.fn(async (sql: string) =>
      sql.includes('GROUP BY') ? [{ currency: 'EUR' }] : [{ n: '0' }],
    );
    const service = new LedgerSyncService(
      { findOne: vi.fn(async () => ({ ledgerBaseCurrency: null })), query } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.getSettings('ws-1');

    const suggestion = query.mock.calls.map(([sql]) => sql).find(sql => sql.includes('GROUP BY'));
    expect(suggestion).toContain(`btrim("currency") <> ''`);
  });
});
