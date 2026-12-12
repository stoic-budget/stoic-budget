import { LedgerAccountsService } from '@/modules/ledger/ledger-accounts.service';
import { LedgerPostingService } from '@/modules/ledger/ledger-posting.service';
import { LedgerSyncService } from '@/modules/ledger/ledger-sync.service';

vi.mock('@/modules/ledger/moved-rows', async importOriginal => ({
  ...(await importOriginal<object>()),
  mirrorsAStatement: async () => false,
}));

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

describe('ledger opening balance with no currency code', () => {
  const opening = { balanceStart: '100.00', bankName: 'ACME Bank', accountNumber: '0001' };

  it('books a statement with a blank code in the workspace currency, then converts it', async () => {
    const { service, getRateQuote } = build('');
    const statement = { ...opening, workspaceId: 'ws-1', currency: '', createdAt: new Date('2026-05-02') };

    (service as any).reconcileOpening = vi.fn(async () => ({ status: 'posted' }));
    const result = await (service as any).postOpeningBalance('ws-1', statement, BASE, 'opening');

    expect(result.outcome.status).not.toBe('failed');
    expect(getRateQuote).toHaveBeenCalledWith(WORKSPACE_CURRENCY, BASE, '2026-05-02', expect.anything());
    expect(getRateQuote).not.toHaveBeenCalledWith('', BASE, expect.anything(), expect.anything());
  });

  it('books a wallet with a blank code in the workspace currency', async () => {
    const { service } = build('');
    const accounts = (service as any).accountsService;
    (service as any).transactionRepository = { findOne: vi.fn(async () => null), exists: vi.fn(async () => false), query: vi.fn(async () => []) };
    const wallet = { id: 'w-1', workspaceId: 'ws-1', currency: '  ', initialBalance: '50.00', createdAt: new Date('2026-05-02') };

    await (service as any).postWalletOpeningBalance('ws-1', wallet, BASE, 'opening').catch(() => undefined);

    expect(accounts.walletCashAccountId).toHaveBeenCalledWith('ws-1', { ...wallet, currency: WORKSPACE_CURRENCY }, WORKSPACE_CURRENCY);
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

describe('wallet cash account of a wallet with no currency code (the real accounts service)', () => {
  const wallet = { id: 'w-1', name: 'Pocket', workspaceId: 'ws-1', currency: ' ' };

  /** The posting service over a real LedgerAccountsService whose one wallet account already exists. */
  function buildReal() {
    const { service } = build('');
    const accountRepository = { findOne: vi.fn(async () => ({ id: 'cash-w1' })) };
    const accounts = new LedgerAccountsService(accountRepository as never, {} as never, {} as never);
    vi.spyOn(accounts, 'systemAccountIds').mockResolvedValue({});
    (service as any).accountsService = accounts;
    (service as any).walletRepository = { findOne: vi.fn(async () => wallet) };
    (service as any).transactionRepository = { findOne: vi.fn(async () => null), exists: vi.fn(async () => false), query: vi.fn(async () => []) };
    return service as any;
  }

  it('puts the wallet rows and its opening balance on the same cash account', async () => {
    const service = buildReal();
    service.reconcileOpening = vi.fn(async () => ({ status: 'posted' }));
    const row = { workspaceId: 'ws-1', walletId: 'w-1' };

    const rowAccount = await service.cashAccountOf(row, null, WORKSPACE_CURRENCY);
    const opening = await service.postWalletOpeningBalance(
      'ws-1',
      { ...wallet, initialBalance: '50.00', createdAt: new Date('2026-05-02') },
      BASE,
      'opening',
    );

    expect(rowAccount).toBe('cash-w1');
    expect(opening.cashAccountId).toBe(rowAccount);
  });

  it('still sends a row in another currency than the wallet to no wallet account', async () => {
    const service = buildReal();

    expect(await service.cashAccountOf({ workspaceId: 'ws-1', walletId: 'w-1' }, null, 'GBP')).toBeNull();
  });
});
