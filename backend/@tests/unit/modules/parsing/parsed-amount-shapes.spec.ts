import { moneyIn } from '@/modules/parsing/helpers/bank-sms-money.helper';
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

describe('a three-decimal figure with no thousands separator (#2139)', () => {
  const RECEIVED = new Date('2026-11-29T12:00:00Z');
  const SHOP = 'Example Kiosk';

  it.each([
    ['KWD 1234.567', 1234.567, 'KWD'],
    ['BHD 25000.125', 25000.125, 'BHD'],
    ['OMR 1000.005', 1000.005, 'OMR'],
    ['JOD 1234.567', 1234.567, 'JOD'],
    ['TND 1234.567', 1234.567, 'TND'],
    ['1234.567 KWD', 1234.567, 'KWD'],
    ['25000.125 BHD', 25000.125, 'BHD'],
    ['1234.567 JOD', 1234.567, 'JOD'],
    ['1234.567 TND', 1234.567, 'TND'],
    ['KWD1234.567', 1234.567, 'KWD'],
    ['1234.567KWD', 1234.567, 'KWD'],
  ])('keeps the fils of %s', (figure, amount, currency) => {
    expect(parseBankSms(`${figure} debited from A/c XX0011 at ${SHOP}`, RECEIVED)).toMatchObject({
      amount,
      currency,
      merchant: SHOP,
    });
  });
});

describe('figures the three-decimal fix leaves as they were', () => {
  const RECEIVED = new Date('2026-11-29T12:00:00Z');
  const spent = (figure: string) =>
    parseBankSms(`${figure} spent on your card at ACME Store`, RECEIVED);

  it.each([
    // Three decimals with a thousands separator.
    ['KWD 1,234.567', 1234.567],
    ['KWD 12.345', 12.345],
    ['1,234.567 KWD', 1234.567],
    ['KWD 1234.5', 1234.5],
    ['KWD 1234', 1234],
    ['KWD 1,234', 1234],
    // Only a dot carries fils, as before.
    ['KWD 1234,567', 1234],
    // Two decimals, either separator, either side.
    ['EUR 1234.56', 1234.56],
    ['1.234,56 EUR', 1234.56],
    ['EUR 1.234,56', 1234.56],
    ['USD 1,234.56', 1234.56],
    ['INR 1,02,801.86', 102801.86],
    ['1 234,56 RUB', 1234.56],
    // No decimals.
    ['JPY 1234', 1234],
    ['JPY 1,234', 1234],
    ['1.234 JPY', 1234],
    // A dot then three digits is thousands in a two-decimal currency.
    ['EUR 1.250', 1250],
    ['USD 1,234,567', 1234567],
  ])('reads %s as %s', (figure, amount) => {
    expect(spent(figure)).toMatchObject({ amount });
  });

  it.each([
    ['4521.889 USD 12.50', 12.5, 'USD'],
    ['4521.889 JPY 1200', 1200, 'JPY'],
  ])('still reads the money after %s', (figure, amount, currency) => {
    expect(spent(figure)).toMatchObject({ amount, currency });
  });
});

// Known wrong, kept for now so this fix changes no two-decimal currency: #2144 decides what such a message shows.
describe('three decimals in a two-decimal currency, read wrong as before (#2144)', () => {
  const RECEIVED = new Date('2026-11-29T12:00:00Z');
  const spent = (figure: string) =>
    parseBankSms(`${figure} spent on your card at ACME Store`, RECEIVED);

  it.each([
    ['USD 1234.567', 1234],
    ['INR 1,02,801.865', 102801],
  ])('still drops the last digits of %s, never reading a thousand times more', (figure, amount) => {
    expect(spent(figure)).toMatchObject({ amount });
  });

  it('still ends the money of USD 1234.567 before its dot', () => {
    expect(moneyIn('USD 1234.567 paid')).toEqual([{ start: 0, end: 8, amount: 1234, currency: 'USD' }]);
  });

  it('still finds no amount in 1234.567 USD', () => {
    expect(spent('1234.567 USD')).toEqual({ ignored: 'no_amount' });
  });
});

describe('a balance in a three-decimal currency is not the payment', () => {
  const RECEIVED = new Date('2026-11-29T12:00:00Z');
  const SHOP = 'Example Kiosk';
  const WORDS = ['Solde disponible', 'رصيد', 'الرصيد', 'Remaining', 'Outstanding', 'Total due'];
  const BALANCE = 1234.567;
  const PAID = 12.5;

  it('books the purchase after a French balance', () => {
    expect(
      parseBankSms(`Solde disponible ${BALANCE} TND. Achat TND 12.500 chez ${SHOP}`, RECEIVED),
    ).toMatchObject({ amount: PAID, currency: 'TND' });
  });

  it.each(
    WORDS.flatMap(word => [
      `${word} KWD ${BALANCE}. Spent KWD 12.500 at ${SHOP}`,
      `${word} ${BALANCE} KWD. Spent 12.500 KWD at ${SHOP}`,
    ]),
  )('books the payment, not the balance: %s', text => {
    expect(parseBankSms(text, RECEIVED)).toMatchObject({ amount: PAID, currency: 'KWD' });
  });

  it.each(WORDS.flatMap(word => [`${word} KWD ${BALANCE}`, `${word} ${BALANCE} KWD`]))(
    'skips a message with only a balance: %s',
    text => {
      expect(parseBankSms(text, RECEIVED)).toEqual({ ignored: 'no_amount' });
    },
  );
});
