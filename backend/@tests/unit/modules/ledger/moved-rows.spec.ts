import { bankStatementSql, isOwnEntry } from '@/modules/ledger/moved-rows';

describe('own entries of an account', () => {
  it.each(['manual-expense', 'receipt-scan', 'sms'])('counts a %s document as the account’s own entry', detectedBy => {
    expect(isOwnEntry({ parsingDetails: { detectedBy } })).toBe(true);
    expect(bankStatementSql('s')).toContain(`'${detectedBy}'`);
  });

  it("keeps a bank's statement a statement", () => {
    expect(isOwnEntry({ parsingDetails: { detectedBy: 'header-name' } })).toBe(false);
    expect(isOwnEntry(null)).toBe(false);
  });
});
