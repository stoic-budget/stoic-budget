import { localDay } from '@/common/recurrence/date-only';
import {
  findStatementAmounts,
  isAmountPart,
  parseStatementAmount,
} from '@/modules/parsing/helpers/statement-amount.helper';
import {
  detectStatementCurrency,
  findAccountNumber,
  findBalanceRowPeriod,
  findStatementBalances,
  findStatementAnchor,
  findStatementPeriod,
  isBalanceLabel,
  isCreditCardStatement,
  isTotalsLabel,
  readAccountHeading,
} from '@/modules/parsing/helpers/statement-metadata.helper';

describe('parseStatementAmount', () => {
  it.each([
    ['1,902.69', 1902.69],
    ['-1.450,77 €', -1450.77],
    ['1 200,45 $', 1200.45],
    ['SGD 15,450.75', 15450.75],
    ['S$ 12.00', 12],
    ['(12.00)', -12],
    ['100.00-', -100],
    ['0.00', 0],
    ['-R2 000.00', -2000],
    ['R7 822.73', 7822.73],
    ['RM12.00', 12],
    ['.11', 0.11],
    ['1.500,00 (-)', -1500],
    ['120.000,00(+)', 120000],
    ['1,000.00 Cr', 1000],
    ['250.00 DR', -250],
    ['3,193.31Cr', 3193.31],
    ['1,02,801.86', 102801.86],
    ['12,34,567.00', 1234567],
    ['114.40Dr', -114.4],
  ])('reads %s', (text, expected) => {
    expect(parseStatementAmount(text)).toBe(expected);
  });

  it.each(['8373579', '44-2019-US', '1/3', '38.2gal', '2025', 'AR12.00'])('rejects %s', text => {
    expect(parseStatementAmount(text)).toBeNull();
  });

  it('keeps the sign of a figure whose currency sign is a letter', () => {
    expect(findStatementAmounts('ATM WITHDRAWAL -R2 000.00 R5 702.73')).toEqual([-2000, 5702.73]);
    expect(findStatementAmounts('Beginning Balance $3.22- Low 4.00')).toEqual([-3.22, 4]);
    expect(findStatementAmounts('REF 12.50-ACME')).toEqual([12.5]);
    expect(findStatementAmounts('14,000.00 1,02,801.86')).toEqual([14000, 102801.86]);
    expect(isAmountPart('-R2')).toBe(true);
    expect(isAmountPart('-$503.00')).toBe(true);
    expect(isAmountPart('$4,082.88')).toBe(true);
    expect(parseStatementAmount('-$503.00')).toBe(-503);
    expect(isAmountPart('R2D2')).toBe(false);
  });

  it("reads thousands grouped by an apostrophe, the Swiss way: 1'234.56 (#1139)", () => {
    expect(parseStatementAmount("1'234.56")).toBe(1234.56);
    expect(parseStatementAmount("-5'000.00")).toBe(-5000);
    expect(parseStatementAmount('10’000.00')).toBe(10000);
    expect(isAmountPart("1'234.56")).toBe(true);
    expect(findStatementAmounts("Saldo 10'000.00 Belastung 1'234.56")).toEqual([10000, 1234.56]);
  });
});

describe('statement-metadata.helper', () => {
  it('reads a US bank by its deposit insurance when it prints no currency (#675)', () => {
    expect(detectStatementCurrency('ACME BANK N.A. MEMBER FDIC')).toBe('USD');
    expect(detectStatementCurrency('Deposits are FDIC-insured')).toBe('USD');
    expect(detectStatementCurrency('ACME BANK statement')).toBeNull();
  });

  it('takes the ISO code printed most often, upper case only', () => {
    expect(detectStatementCurrency('Try our app. EUR 1.00 and EUR 2.00, once USD')).toBe('EUR');
    expect(detectStatementCurrency('Try our new app today')).toBeNull();
    expect(detectStatementCurrency('ACCOUNT NO 100000001 CURRENCY LKR')).toBe('LKR');
    // The currency named in capitals in the title outweighs a foreign amount quoted once.
    expect(
      detectStatementCurrency('RELEVE DE COMPTES EN EUROS\nMt initial : 29,89 RON\nRELEVE DE COMPTES EN EUROS'),
    ).toBe('EUR');
  });

  it('reads which dollar from the prefix or the country', () => {
    expect(detectStatementCurrency('Total S$ 12.00')).toBe('SGD');
    expect(detectStatementCurrency('Example Bank Canada Inc.\nSolde 10,00 $')).toBe('CAD');
    expect(detectStatementCurrency('www.example-bank.com.au\nBalance $97.39')).toBe('AUD');
    expect(detectStatementCurrency('Charged in Australian dollars $5.00')).toBe('AUD');
    expect(detectStatementCurrency('Balance $10.00')).toBe('USD');
    expect(detectStatementCurrency('Saldo 10,00 €')).toBe('EUR');
  });

  it('reads pesos from the country name when no currency is printed', () => {
    expect(detectStatementCurrency('San Fernando\nSta. Ana Pampanga\nPhilippines\nBalance 10.00')).toBe('PHP');
  });

  it('reads rand from the country or its domain when no currency is printed', () => {
    expect(detectStatementCurrency('Client Care ClientCare@example.co.za\nBalance 10.00')).toBe('ZAR');
  });

  it('reads rupees from an Indian bank code when no currency is printed', () => {
    expect(detectStatementCurrency('IFSC Code :EXMP0000001\nBalance 1490.11')).toBe('INR');
    expect(detectStatementCurrency('Balance 1490.11')).toBeNull();
  });

  it('reads reais from Brazilian payment words when no currency is printed', () => {
    expect(detectStatementCurrency('PIX - Recebido\n1.500,00 (+)')).toBe('BRL');
  });

  it.each([
    ['Saldo Anterior', true],
    ['S A L D O', true],
    ['SALDO', true],
    ['Opening Balance', true],
    ['Balance transfer fee', false],
    ['PIX - Recebido', false],
  ])('tells whether %s states a balance', (description, expected) => {
    expect(isBalanceLabel(description)).toBe(expected);
  });

  it('reads a currency sign written with letters, glued to the figure', () => {
    expect(detectStatementCurrency('Current Balance R13.40\nFEE -R60.00 R5 642.73')).toBe('ZAR');
    expect(detectStatementCurrency('Baki RM1,200.00')).toBe('MYR');
    expect(detectStatementCurrency('Saldo R$ 10,00')).toBe('BRL');
    expect(detectStatementCurrency('Ref R2D2 and route R66')).toBeNull();
  });

  it('finds the account number after its label, skipping a label with no number', () => {
    expect(findAccountNumber('Account Account No. Balance\nAccount Number 1234-5678-9012')).toBe(
      '1234-5678-9012',
    );
    expect(findAccountNumber('Account Number: XXXX XXXX XXXX 0001\nNext line 42')).toBe(
      'XXXX XXXX XXXX 0001',
    );
    expect(findAccountNumber('Numéro De Compte: 00001-002-0000003')).toBe('00001-002-0000003');
    expect(findAccountNumber('IBAN: NL00 TEST 0123 4567 89')).toBe('NL00TEST0123456789');
    expect(findAccountNumber('Agência: 0001-9 Conta: 10000-1')).toBe('10000-1');
    expect(findAccountNumber('Primary Account: 1234567890')).toBe('1234567890');
    expect(findAccountNumber('MEMBER ONE Acct #1234567890 Page 2 of 2')).toBe('1234567890');
    expect(findAccountNumber('FINANCIAL SUMMARY ACCOUNT# BALANCE')).toBeNull();
  });

  it('reads the statement period in either numeric order or with month names', () => {
    const dayMonth = (date?: Date) => date && [date.getDate(), date.getMonth() + 1];
    const us = findStatementPeriod('Opening/Closing Date 09/01/2025 - 09/30/2025', 'mdy');
    const fr = findStatementPeriod('1 janvier 2025 - 31 janvier 2025', 'dmy');
    expect([dayMonth(us?.from), dayMonth(us?.to)]).toEqual([[1, 9], [30, 9]]);
    expect([dayMonth(fr?.from), dayMonth(fr?.to)]).toEqual([[1, 1], [31, 1]]);
    expect(findStatementPeriod('Due 10/24/2025, issued 09/30/2025', 'mdy')).toBeNull();
    const colons = findStatementPeriod('for the period (From : 23-08-2023 To : 24-01-2024)', 'dmy');
    expect([dayMonth(colons?.from), dayMonth(colons?.to)]).toEqual([[23, 8], [24, 1]]);
    const zoned = findStatementPeriod('1 March 2023 [GMT+07:00] - 8 August 2023 [GMT+07:00]', 'dmy');
    expect([dayMonth(zoned?.from), dayMonth(zoned?.to)]).toEqual([[1, 3], [8, 8]]);
  });

  it('reads the period between dated balance rows, for a month without movements', () => {
    // A period date is local midnight: read its local day, not the UTC one.
    const iso = (date?: Date) => date && localDay(date);
    const text = [
      'Previous Balance / O/S Balance 1,000.00',
      '2020/09/30 Balance Brought Forward 1,000.00',
      '2020/10/31 Balance Carried Forward 1,000.00',
    ].join('\n');
    const period = findBalanceRowPeriod(text, 'dmy');
    expect([iso(period?.from), iso(period?.to)]).toEqual(['2020-09-30', '2020-10-31']);
    expect(findBalanceRowPeriod('2020/09/30 Balance Brought Forward 1,000.00', 'dmy')).toBeNull();
    expect(
      findBalanceRowPeriod('31/10/2020 Opening Balance 5.00\n30/09/2020 Closing Balance 5.00', 'dmy'),
    ).toBeNull();
  });

  it('reads dates without a year against the statement date, not a date years ahead', () => {
    const statement = [
      'Statement date September 7,2017',
      'Your closing balance on Sep 7, 2017',
      'Payments continue MONTHLY until JUN 13, 2027',
    ].join('\n');
    expect(findStatementAnchor(statement, 'dmy')).toEqual(new Date(2017, 8, 7));
    expect(findStatementAnchor('Printed 05/03/2024, due 20/03/2024', 'dmy')).toEqual(
      new Date(2024, 2, 20),
    );
    expect(findStatementAnchor('No dates here', 'dmy')).toBeNull();
  });

  it('reads balances from labels, skipping dates and taking the last figure', () => {
    const text = [
      "Solde d'ouverture 1 janvier 2025 10 750,00 $",
      'Balance Carried Forward: 2,181.67 2,002.15 15,271.23',
    ].join('\n');
    expect(findStatementBalances(text, 'dmy')).toEqual({ start: 10750, end: 15271.23 });
  });

  it('skips a label line without a figure and reads the next one', () => {
    const text = 'New Balance  REWARDS SUMMARY\nPrevious Balance 1,000.00\nNew Balance 1,250.50';
    expect(findStatementBalances(text, 'mdy')).toEqual({ start: 1000, end: 1250.5 });
  });

  it('reads the amount under a label that stands alone, on its dated line', () => {
    const text = [
      'Beginning balance $1,000.00',
      'on August 1, 2024 Visit our web site',
      'Ending balance',
      'on August 31, 2024 $1,250.50 Please refer to the notice.',
    ].join('\n');
    expect(findStatementBalances(text, 'mdy')).toEqual({ start: 1000, end: 1250.5 });
  });

  it('reads two balances a summary prints side by side on one line', () => {
    const text = 'Previous Balance $900.00 New Balance $200.00\nPayments - $1,000.00';
    expect(findStatementBalances(text, 'mdy')).toEqual({ start: 900, end: 200 });
  });

  it('reads two dated balances, the earlier one opening', () => {
    const text = 'Balance as of 31.05.2025: 900,00 €\nBalance as of 01.05.2025: 1.000,00 €';
    expect(findStatementBalances(text, 'dmy')).toEqual({ start: 1000, end: 900 });
  });

  it('reads "balance on <date>", not the figure a box beside it prints on the line', () => {
    const text = [
      'Date of previous statement 19 Jun 2025 Type of Fee Quantity Total',
      'Balance on 20 Jun 2025 £1,000.00 Debit card fee 8 £2.80',
      'Money in £300.00',
      'Money out £50.00',
      'Balance on 20 Jul 2025 £1,250.00 section and on the reverse.',
    ].join('\n');
    expect(findStatementBalances(text, 'dmy')).toEqual({ start: 1000, end: 1250 });
  });

  it('reads an account heading: the number right after the word for account', () => {
    expect(readAccountHeading('HKD Current Account — 000-000001-001 (Continued)')).toEqual({
      accountNumber: '000-000001-001',
      currency: 'HKD',
    });
    expect(readAccountHeading('Numéro de compte: 00001-002-0000003')).toEqual({
      accountNumber: '00001-002-0000003',
    });
    expect(readAccountHeading('A/C NO: 10000002')).toEqual({ accountNumber: '10000002' });
    expect(readAccountHeading('EXAMPLE CITY 19850-1423 Account number: XXXX XXXX 0001')).toBeNull();
    expect(readAccountHeading('Account Summary')).toBeNull();
    expect(readAccountHeading('Example Savings - 1234567890')).toEqual({
      accountNumber: '1234567890',
    });
    expect(readAccountHeading('Statement Period: 11/19/2016 - 12/16/2016')).toBeNull();
    expect(readAccountHeading('Order - 12345')).toBeNull();
    expect(readAccountHeading('100000000001 (100)')).toEqual({ accountNumber: '100000000001' });
    expect(readAccountHeading('PRIMARY SAVINGS  ACCT# 1')).toEqual({ accountNumber: '1' });
    expect(readAccountHeading('SEE ACCT# 1 FOR DETAILS 100.00')).toBeNull();
    expect(readAccountHeading('Cheque 4309 (100)')).toBeNull();
    expect(readAccountHeading('100000000001 (100) 116.61')).toBeNull();
  });

  it('tells a card statement by its wording', () => {
    expect(isCreditCardStatement('Minimum Payment Due 35.00\nPayment Due Date 10/24/2025')).toBe(true);
    expect(isCreditCardStatement('Payment received, thank you')).toBe(false);
    // A bank account's notes on a credit line ask for no payment.
    expect(
      isCreditCardStatement('HOME EQUITY LINE OF CREDIT\nCREDIT LINE FINANCE CHARGE\nagainst your credit limit'),
    ).toBe(false);
  });

  it('tells a totals line from a row, wherever the label stands', () => {
    expect(isTotalsLabel('Total')).toBe(true);
    expect(isTotalsLabel('TRANSACTION TOTAL')).toBe(true);
    expect(isTotalsLabel('Money out:')).toBe(true);
    expect(isTotalsLabel('Card Payment to ACME Store')).toBe(false);
    expect(isTotalsLabel('ACME Totalcare')).toBe(false);
  });
});

describe('a previous statement\'s balance', () => {
  it('opens at "BALANCE - PREVIOUS STATEMENT"', () => {
    expect(findStatementBalances('BALANCE - PREVIOUS STATEMENT 12.00\nMAY 31 NEW BALANCE 4.00-', 'mdy')).toEqual({
      start: 12,
      end: -4,
    });
  });
});

describe('the currency a money column names', () => {
  it('outranks codes in the rows\' notes', () => {
    const text = ['Date Description (GBP) Amount (GBP) Balance', 'Amount: EUR -109.40.', 'Amount: EUR -99.17.', 'EUR 1.00'].join(
      '\n',
    );
    expect(detectStatementCurrency(text)).toBe('GBP');
    expect(detectStatementCurrency('Withdrawal Deposit Balance(INR)\nUSD 1.00 USD 2.00')).toBe('INR');
  });

  it('is the sign glued to most figures, over the codes of converted amounts', () => {
    const rows = ['ACME Store -11,64€', 'Original amount 99.00 HKD', 'ACME Cafe -5,00€', 'Original amount 37.00 HKD'];
    expect(detectStatementCurrency([...rows, 'Member One +400,00€'].join('\n'))).toBe('EUR');
    // Two signed figures say nothing yet: the codes decide.
    expect(detectStatementCurrency(rows.join('\n'))).toBe('HKD');
  });
});

describe('a currency sign after the figure', () => {
  it('is part of the amount: "-300,00€"', () => {
    expect(isAmountPart('-300,00€')).toBe(true);
    expect(isAmountPart('+400,00€')).toBe(true);
    expect(parseStatementAmount('-300,00€')).toBe(-300);
  });
});

describe('a minus spaced after the figure', () => {
  it('signs the amount: "6.22 -"', () => {
    expect(parseStatementAmount('6.22 -')).toBe(-6.22);
    expect(parseStatementAmount('1,000.00 -')).toBe(-1000);
  });
});

describe('a currency named in words', () => {
  it('after its label: "Currency : Kenyan Shilling"', () => {
    expect(detectStatementCurrency('From : 01/08/2024\nCurrency : Kenyan Shilling\nUSD 1.00')).toBe('KES');
  });
});

describe('Romanian statements', () => {
  it('name the leu "LEI" after its label', () => {
    expect(detectStatementCurrency('Tip cont: curent\nValuta: LEI\nEUR 1.00')).toBe('RON');
  });

  it('open at "Sold initial" and close at "Sold final"', () => {
    expect(isBalanceLabel('Sold final')).toBe(true);
    expect(isBalanceLabel('Sold inițial')).toBe(true);
  });
});

describe('a plus after the figure', () => {
  it('is the amount\'s sign: "£13.53+"', () => {
    expect(parseStatementAmount('£13.53+')).toBe(13.53);
    expect(isAmountPart('£13.53+')).toBe(true);
    expect(parseStatementAmount('£67.39-')).toBe(-67.39);
  });
});

describe('Dr and Cr in brackets after the figure', () => {
  it('sign the amount: "300.00 (Dr)", "10000.00 (Cr)"', () => {
    expect(parseStatementAmount('300.00 (Dr)')).toBe(-300);
    expect(parseStatementAmount('10000.00 (Cr)')).toBe(10000);
    expect(isAmountPart('(Dr)')).toBe(true);
  });
});
