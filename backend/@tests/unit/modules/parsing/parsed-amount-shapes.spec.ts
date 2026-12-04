import { parseBankSms } from '@/modules/parsing/helpers/bank-sms.helper';
import { BerekeNewParser } from '@/modules/parsing/parsers/bereke-new.parser';
import { parseOfx } from '@/modules/parsing/parsers/statement-formats.util';

const ofx = (amount: string, balance: string) => `<OFX><STMTRS><CURDEF>EUR<ACCTID>111
<BANKTRANLIST><STMTTRN><DTPOSTED>20260903<TRNAMT>${amount}<FITID>1<NAME>ACME STORE</STMTTRN></BANKTRANLIST>
<LEDGERBAL><BALAMT>${balance}</LEDGERBAL></STMTRS></OFX>`;

describe('OFX figures', () => {
  it.each([
    ['1500,75', 1500.75],
    ['-1,234.56', -1234.56],
    ['1.234,56', 1234.56],
    ['90.00', 90],
  ])('reads a balance of %s', (balance, value) => {
    expect(parseOfx(ofx('-10.00', balance)).metadata.balanceEnd).toBe(value);
  });

  it.each([
    ['-1,234.56', 1234.56],
    ['-1.234,56', 1234.56],
    // A lone comma stays a decimal one.
    ['-42,50', 42.5],
    ['-1,500', 1.5],
  ])('reads an amount of %s', (amount, debit) => {
    expect(parseOfx(ofx(amount, '0')).transactions[0].debit).toBe(debit);
  });
});

describe('Bereke text fallback figures', () => {
  const read = (text: string) =>
    (Object.create(BerekeNewParser.prototype) as BerekeNewParser)['extractAmountsFromText'].call(
      Object.create(BerekeNewParser.prototype),
      text,
    );

  it.each([
    ['50000.00', [50000]],
    ['1 000,00 and 12345,50', [1000, 12345.5]],
    ['250.00', [250]],
  ])('reads "%s"', (text, amounts) => {
    expect(read(text)).toEqual(amounts);
  });
});

describe('a bank message in a currency with three decimals', () => {
  it.each([
    ['KWD 12.345 debited from your account at ACME Store', 12.345],
    ['BHD 0.125 spent on your card at ACME Store', 0.125],
    ['USD 12.34 spent on your card at ACME Store', 12.34],
  ])('keeps its figure: %s', (text, amount) => {
    expect(parseBankSms(text, new Date('2026-11-29T12:00:00Z'))).toMatchObject({ amount });
  });
});
