import { describe, expect, it } from 'vitest';
import { initialImportChoices } from './import-choices';

describe('initialImportChoices', () => {
  it('opens a trades import on the investment account it was given, creating holdings', () => {
    expect(
      initialImportChoices({ id: 'account-1', currency: 'USD', investment: true }, 'EUR'),
    ).toMatchObject({
      investmentAccountId: 'account-1',
      createMissingHoldings: true,
      walletId: '',
      currency: 'USD',
    });
  });

  it('keeps a bank account as the wallet the rows go to', () => {
    expect(initialImportChoices({ id: 'account-1', currency: 'USD' }, 'EUR')).toMatchObject({
      walletId: 'account-1',
      investmentAccountId: '',
      createMissingHoldings: false,
    });
  });
});
