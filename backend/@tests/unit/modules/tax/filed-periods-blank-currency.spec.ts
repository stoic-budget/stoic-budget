import { TransactionType } from '@/entities/transaction.entity';
import { notInFiledReturn } from '@/modules/tax/filed-periods';

// The return was filed in the jurisdiction's currency (EUR); the workspace keeps its books in USD.
const filed = {
  workspaceId: 'ws-1',
  periodStart: '2026-01-01',
  periodEnd: '2026-03-31',
  filedAt: new Date('2026-04-10'),
  snapshot: [],
  currency: 'EUR',
};

const row = (currency: string) => ({
  id: 'tx-1',
  transactionDate: new Date('2026-02-10'),
  counterpartyName: 'ACME Store',
  currency,
  transactionType: TransactionType.INCOME,
  taxAmount: '20.00',
  taxNetAmount: '100.00',
  verifiedAt: new Date('2026-02-11'),
  returnChangedAt: null,
});

describe('rows a filed return does not hold, with a blank currency code', () => {
  it.each([
    ['empty', ''],
    ['spaces only', '  '],
  ])('reads a %s code as the workspace currency: its rate to the return currency is missing', async (_name, code) => {
    const transactions = {
      find: async () => [row(code)],
      manager: { query: async () => [], exists: async () => false },
    };
    const rates = { workspaceCurrency: async () => 'USD', getRateOrNull: async () => null };

    const listed = await notInFiledReturn(transactions as never, rates as never, filed as never);

    expect(listed).toMatchObject([{ transactionId: 'tx-1', reason: 'no_rate' }]);
  });
});
