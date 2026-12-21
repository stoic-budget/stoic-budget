import { looksLikeCsvText } from '@/common/utils/csv-text-sniff.util';

describe('looksLikeCsvText', () => {
  it('takes table text, with tabs and any line ending', () => {
    expect(looksLikeCsvText('Date,Amount\r\n01.01.2024,100\r\n')).toBe(true);
    expect(looksLikeCsvText('Date\tAmount\n01.01.2024\t100\n')).toBe(true);
    expect(looksLikeCsvText('')).toBe(true);
  });

  it.each([
    ['a NUL byte', 'Date,Amount\u0000'],
    ['another control byte', 'Date\u0001,Amount'],
    ['markup', '  <html><body></body></html>'],
    ['an OFX statement', 'OFXHEADER:100\n<OFX></OFX>'],
    ['a QIF statement', '!Type:Bank\nD01/01/2024\n'],
    ['a camt statement', '<Document>BkToCstmrStmt</Document>'],
    ['an MT940 statement', ':20:REF1\n:61:2401010101D12,50NMSCNONREF\n'],
  ])('refuses %s', (_kind, sample) => {
    expect(looksLikeCsvText(sample)).toBe(false);
  });
});
