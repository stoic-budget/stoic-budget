import { walletItem } from '@/modules/wallets/wallet-item';
import type { WalletLedger } from '@/modules/wallets/wallet-ledger';

const wallet = {
  id: 'w1',
  currency: 'EUR',
  initialBalance: '100',
  type: 'checking',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  creditLimit: null,
} as never;
const ledger = (over: Partial<WalletLedger>): WalletLedger => ({
  days: [{ date: '2026-10-01', net: -30 }],
  net: -30,
  count: 1,
  lastDate: '2026-10-01',
  unconverted: [],
  firstUnrated: null,
  ...over,
});

describe('walletItem', () => {
  it('has the opening balance plus the rows when every row has a rate', () => {
    const item = walletItem(wallet, ledger({}), 0, new Map());

    expect(item.balance).toBe(70);
    expect(item.unconvertedCurrencies).toEqual([]);
  });

  it('has no balance, reconciliation or check while a row has no rate, and names the currency', () => {
    const reconciliation = { statementBalance: 70, difference: 0 } as never;
    const item = walletItem(
      wallet,
      ledger({ unconverted: ['XTS'], firstUnrated: '2026-10-02' }),
      0,
      new Map([['w1', reconciliation]]),
    );

    expect(item.balance).toBeNull();
    expect(item.reconciliation).toBeNull();
    expect(item.balanceCheck).toBeNull();
    expect(item.unconvertedCurrencies).toEqual(['XTS']);
  });
});
