import { statementCashKey } from '@/modules/ledger/ledger-accounts.service';
import { earliestOwn, latestStatementsOwnCurrency } from '@/modules/ledger/moved-rows';

const OWN = 'EUR';
const statement = {
  bankName: 'ACME Bank',
  accountNumber: '0001',
  currency: '',
  balanceEnd: '10.00' as never,
  parsingDetails: null,
};
const ownKey = statementCashKey('ACME Bank', '0001', OWN);

describe('statement cash key of a statement with no currency code', () => {
  it('keys the opening balance statement under the workspace currency', async () => {
    const rates = { workspaceCurrency: vi.fn(async () => OWN) };

    const earliest = await earliestOwn(rates, 'ws-1', [statement]);

    expect([...earliest.keys()]).toEqual([ownKey]);
  });

  it('finds the latest statement for the balance check under the same key', async () => {
    const workspaces = { findOne: vi.fn(async () => ({ currency: OWN })) };

    const latest = await latestStatementsOwnCurrency(workspaces as never, 'ws-balance', [
      statement,
    ]);

    expect(latest.has(ownKey)).toBe(true);
    expect(latest.has(statementCashKey('ACME Bank', '0001', ''))).toBe(false);
  });

  it('does not look the currency up when every statement has a code', async () => {
    const rates = { workspaceCurrency: vi.fn(async () => OWN) };

    await earliestOwn(rates, 'ws-1', [{ ...statement, currency: 'usd' }]);

    expect(rates.workspaceCurrency).not.toHaveBeenCalled();
  });
});
