import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';

describe('CsvParser', () => {
  let dir: string;
  const parser = new CsvParser();

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-parser-'));
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const parse = (name: string, lines: string[]) => {
    const filePath = path.join(dir, name);
    fs.writeFileSync(filePath, lines.join('\n'), 'utf-8');
    return parser.parse(filePath);
  };

  const day = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()];

  it("books a Revolut row's fee as money out of its own (#1831)", async () => {
    const header = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';
    const atm = 'Cash at ACME Bank';
    const parsed = await parse('revolut-fees.csv', [
      header,
      'TOPUP,Current,2026-03-01 09:00:00,2026-03-01 09:00:05,Top-Up by *1234,500.00,0.00,EUR,COMPLETED,500.00',
      `ATM,Current,2026-03-02 10:00:00,2026-03-02 10:00:03,${atm},-100.00,2.00,EUR,COMPLETED,398.00`,
      'CARD_PAYMENT,Current,2026-03-03 12:00:00,2026-03-03 12:00:02,ACME Store,-20.00,0.00,EUR,COMPLETED,378.00',
    ]);

    expect(parsed.transactions.map(t => [t.counterpartyName, t.debit ?? -(t.credit ?? 0)])).toEqual([
      ['Top-Up by *1234', -500],
      [atm, 100],
      ['Revolut', 2],
      ['ACME Store', 20],
    ]);
    const fee = parsed.transactions[2];
    expect(fee).toMatchObject({ paymentPurpose: `Fee: ${atm}`, currency: 'EUR' });
    expect(day(fee.transactionDate)).toEqual(day(parsed.transactions[1].transactionDate));
  });

  it("keeps a Revolut file's currency and money back on a fee given back (#1831)", async () => {
    const header = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';
    const card = (n: number) =>
      `CARD_PAYMENT,Current,2026-03-0${n} 12:00:00,2026-03-0${n} 12:00:02,ACME Store,-5.00,0.00,EUR,COMPLETED,100.00`;
    const atm = (n: number) =>
      `ATM,Current,2026-03-0${n} 10:00:00,2026-03-0${n} 10:00:03,Cash at ACME Bank,-50.00,1.50,USD,COMPLETED,50.00`;
    const mostlyEuro = await parse('revolut-currency.csv', [header, ...[1, 2, 3].map(card), ...[4, 5].map(atm)]);
    expect(mostlyEuro.metadata.currency).toBe('EUR');

    const refund = await parse('revolut-fee-back.csv', [
      header,
      'REFUND,Current,2026-03-06 10:00:00,2026-03-06 10:00:03,ACME Store,20.00,-2.00,EUR,COMPLETED,122.00',
    ]);
    expect(refund.transactions.map(t => [t.credit, t.debit])).toEqual([
      [20, undefined],
      [2, undefined],
    ]);
  });

  it('counts the data lines under the header, read or not (#1381)', async () => {
    const headerOnly = await parse('header-only.csv', ['Date,Payee,Amount', '', '']);
    expect(headerOnly.transactions).toHaveLength(0);
    expect(headerOnly.dataLines).toBe(0);

    const unknown = await parse('unknown-header.csv', ['Foo,Bar,Baz', 'one,two,three', 'four,five,six']);
    expect(unknown.transactions).toHaveLength(0);
    // No header recognised, so its first line counts as well: what matters is not 0.
    expect(unknown.dataLines).toBe(3);

    const read = await parse('read.csv', ['Date,Payee,Amount', '02.03.2026,ACME Store,-12.50']);
    expect(read.dataLines).toBe(1);

    // One line and no header anyone recognises: that line may well be a row.
    const oneLine = await parse('one-line.csv', ['02.03.2026,ACME Store,-12.50']);
    expect(oneLine.dataLines).toBe(1);
  });

  it("reads a three-decimal currency's amounts to the fils, stated or the account's (#1139)", async () => {
    const lines = ['Date,Payee,Amount', '02.03.2026,ACME Store,-12.345', '03.03.2026,Member One,1.500'];
    const stated = await parse('kwd-stated.csv', ['Account statement,KWD', ...lines]);
    expect(stated.transactions.map(row => [row.debit, row.credit])).toEqual([
      [12.345, undefined],
      [undefined, 1.5],
    ]);

    const filePath = path.join(dir, 'kwd-account.csv');
    fs.writeFileSync(filePath, lines.join('\n'), 'utf-8');
    const account = await parser.parse(filePath, undefined, undefined, 'KWD');
    expect(account.transactions.map(row => row.debit ?? row.credit)).toEqual([12.345, 1.5]);
    // The account's currency only reads the amounts; the rows still state none.
    expect(account.transactions[0].currency).toBe('');

    // Two-decimal and zero-decimal accounts read "1.500" as grouping, as before.
    for (const currency of ['EUR', 'USD', 'JPY', undefined]) {
      const read = await parser.parse(filePath, undefined, undefined, currency);
      expect(read.transactions.map(row => row.debit ?? row.credit)).toEqual([12345, 1500]);
    }
  });

  it('reads a decimal comma in a three-decimal file the way the file writes it (#1139)', async () => {
    const write = (name: string, lines: string[]) => {
      const filePath = path.join(dir, name);
      fs.writeFileSync(filePath, lines.join('\n'), 'utf-8');
      return filePath;
    };
    const tnd = write('tnd-comma.csv', [
      'Date;Payee;Amount',
      '02.03.2026;ACME Store;-12,345',
      '03.03.2026;Member One;1 234,567',
      '04.03.2026;ACME Store;-0,5',
    ]);
    const comma = await parser.parse(tnd, undefined, undefined, 'TND');
    expect(comma.transactions.map(row => row.debit ?? row.credit)).toEqual([12.345, 1234.567, 0.5]);

    // A dot-decimal KWD file keeps the comma as its thousands: "1,500" is 1,500 dinars.
    const kwd = write('kwd-dot.csv', [
      'Date,Payee,Amount',
      '02.03.2026,ACME Store,-12.345',
      '03.03.2026,Member One,"1,500"',
      '04.03.2026,Member One,"2,000.250"',
    ]);
    const dot = await parser.parse(kwd, undefined, undefined, 'KWD');
    expect(dot.transactions.map(row => row.debit ?? row.credit)).toEqual([12.345, 1500, 2000.25]);
  });

  describe('the decimal mark question (#1139)', () => {
    const write = (name: string, lines: string[]) => {
      const filePath = path.join(dir, name);
      fs.writeFileSync(filePath, lines.join('\n'), 'utf-8');
      return filePath;
    };
    const header = 'Date;Payee;Amount';
    const allAmbiguous = [header, '02.03.2026;ACME Store;-12,345', '03.03.2026;Member One;1,500'];
    const question = { code: 'decimal_mark', passed: false, detail: { example: '12,345', mark: '.' } };
    const asked = (read: { checks?: { code: string }[] }) =>
      (read.checks ?? []).filter(check => check.code === 'decimal_mark');

    it('asks when every amount of a three-decimal file leaves the mark open', async () => {
      const file = write('tnd-open.csv', allAmbiguous);
      const read = await parser.parse(file, undefined, undefined, 'TND');
      expect(asked(read)).toEqual([question]);
      // Held for review while read with the dot, as before.
      expect(read.transactions.map(row => row.debit ?? row.credit)).toEqual([12345, 1500]);
    });

    it('reads with the chosen mark and asks no more', async () => {
      const file = write('tnd-chosen.csv', allAmbiguous);
      const comma = await parser.parse(file, undefined, undefined, 'TND', ',');
      expect(asked(comma)).toEqual([]);
      expect(comma.transactions.map(row => row.debit ?? row.credit)).toEqual([12.345, 1.5]);
      const dot = await parser.parse(file, undefined, undefined, 'TND', '.');
      expect(asked(dot)).toEqual([]);
      expect(dot.transactions.map(row => row.debit ?? row.credit)).toEqual([12345, 1500]);
    });

    it('does not ask when one figure says the mark for sure', async () => {
      const file = write('tnd-sure.csv', [...allAmbiguous, '04.03.2026;ACME Store;1.234,567']);
      const read = await parser.parse(file, undefined, undefined, 'TND');
      expect(asked(read)).toEqual([]);
      expect(read.transactions.map(row => row.debit ?? row.credit)).toEqual([12.345, 1.5, 1234.567]);
    });

    it('does not ask when the other figures settle the mark', async () => {
      const file = write('tnd-hint.csv', [header, '02.03.2026;ACME Store;-12,345', '03.03.2026;Member One;0,50']);
      const read = await parser.parse(file, undefined, undefined, 'TND');
      expect(asked(read)).toEqual([]);
      expect(read.transactions.map(row => row.debit ?? row.credit)).toEqual([12.345, 0.5]);
      // A figure reading the other mark before three digits contradicts the hint.
      const contradicted = write('tnd-contra.csv', [header, '02.03.2026;ACME Store;-12.345', '03.03.2026;Member One;0,50']);
      expect(asked(await parser.parse(contradicted, undefined, undefined, 'TND'))).toHaveLength(1);
    });

    it('names a figure with a whole part, and one without when nothing else is open', async () => {
      const both = write('kwd-no-whole.csv', [header, '02.03.2026;ACME Store;-,500', '03.03.2026;Member One;1,500']);
      expect(asked(await parser.parse(both, undefined, undefined, 'KWD'))[0]).toMatchObject({ detail: { example: '1,500' } });
      const only = write('kwd-only-no-whole.csv', [header, '02.03.2026;ACME Store;-,500']);
      expect(asked(await parser.parse(only, undefined, undefined, 'KWD'))[0]).toMatchObject({ detail: { example: ',500' } });
    });

    it('quotes a figure of a three-decimal row, not of another currency', async () => {
      const file = write('mixed.csv', [
        'Date;Payee;Amount;Currency',
        '02.03.2026;ACME Store;1,500;USD',
        '03.03.2026;Member One;0,250;KWD',
      ]);
      const read = await parser.parse(file);
      expect(asked(read)).toEqual([{ code: 'decimal_mark', passed: false, detail: { example: '0,250', mark: '.' } }]);
    });

    it('does not ask in a two-decimal currency, where "1,500" is 1,500', async () => {
      const file = write('eur-open.csv', allAmbiguous);
      for (const currency of ['EUR', 'JPY', undefined]) {
        const read = await parser.parse(file, undefined, undefined, currency);
        expect(asked(read)).toEqual([]);
      }
    });

    it('does not ask when the figures have no mark before three digits', async () => {
      const file = write('tnd-plain.csv', [header, '02.03.2026;ACME Store;-12', '03.03.2026;Member One;1,50']);
      const read = await parser.parse(file, undefined, undefined, 'TND');
      expect(asked(read)).toEqual([]);
    });
  });

  it('passes a row with an unreadable date on to be counted, not an empty one (#636)', async () => {
    const result = await parse('bad-date.csv', [
      'Date,Payee,Amount',
      '02.03.2026,ACME Store,-12.00',
      '31.02.2026,Member One,-5.00',
      '15 марта 2026,Member One,-7.00',
      '31.03.2026 Balance transfer,Member One,-2.00',
      ',Total,-17.00',
      'Total 2026,,-17.00',
      'Page 2 of 5,,',
      '12:30,Member One,-5.00',
      '123456,Member One,-5.00',
    ]);

    // Kept: the read rows; lost and counted: 31.02 and "15 марта"; quiet: the rest.
    expect(result.transactions.map(t => t.debit)).toEqual([12, 5, 7, 2]);
    expect(result.transactions.map(t => Number.isNaN(t.transactionDate.getTime()))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(result.metadata.dateFrom.getTime()).not.toBeNaN();
  });

  it('keeps the sign printed after a currency mark or as DR (#635)', async () => {
    const result = await parse('signs.csv', [
      'Date,Details,Amount',
      '02.03.2026,ACME Store,$-12.00',
      '03.03.2026,ACME Store,USD -13.00',
      '04.03.2026,ACME Store,14.00 DR',
      '05.03.2026,Member One,15.00 CR',
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([
      [12, undefined],
      [13, undefined],
      [14, undefined],
      [undefined, 15],
    ]);
  });

  it('takes the Amount column, not the Balance Amount before it (#1139)', async () => {
    const result = await parse('balance-amount.csv', [
      'Date,Details,Balance Amount,Amount',
      '02.03.2026,ACME Store,954.90,-45.10',
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([[45.1, undefined]]);
  });

  it('still takes a sole Amount column named after the balance currency (#1139)', async () => {
    const result = await parse('balance-currency.csv', [
      'Date,Details,Amount (balance currency)',
      '02.03.2026,ACME Store,-45.10',
    ]);
    const second = await parse('balance-currency-2.csv', [
      'Date,Details,Amount in balance currency',
      '02.03.2026,ACME Store,-45.10',
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([[45.1, undefined]]);
    expect(second.transactions.map(t => [t.debit, t.credit])).toEqual([[45.1, undefined]]);
  });

  it('keeps a signed debit-column figure as a debit, not a dropped row', async () => {
    const result = await parse('debit-signs.csv', [
      'Date,Details,Debit,Credit',
      '02.03.2026,ACME Store,$-12.00,',
      '03.03.2026,ACME Store,1200 DR,',
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([
      [12, undefined],
      [1200, undefined],
    ]);
  });

  it('reads the ING side column and its year-first dates', async () => {
    const result = await parse('ing.csv', [
      '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen"',
      '"20260302";"ACME Store";"NL00EXMP0000000001";"";"BA";"Af";"12,50";"Betaalautomaat";""',
      '"20260303";"Member One";"NL00EXMP0000000001";"NL00EXMP0000000002";"OV";"Bij";"40,00";"Overschrijving";"Refund"',
    ]);

    expect(result.transactions.map(t => [day(t.transactionDate), t.debit, t.credit])).toEqual([
      [[2026, 3, 2], 12.5, undefined],
      [[2026, 3, 3], undefined, 40],
    ]);
  });

  // #1133: an unsigned amount whose side sits in a column of its own.
  it.each([
    ['Date,Description,Amount,Transaction Type', 'debit', 'credit', false],
    ['Date,Narration,Amount,Dr/Cr', 'DR', 'CR', false],
    ['Date,Description,Transaction Type,Transaction Amount', 'Debit', 'Credit', true],
  ])('reads the side column of %s', async (header, out, into, sideFirst) => {
    const cells = (side: string, amount: string) =>
      sideFirst ? `${side},${amount}` : `${amount},${side}`;
    const result = await parse('side.csv', [
      header,
      `03/02/2026,ACME Store,${cells(out, '45.10')}`,
      `03/03/2026,Payroll Example Ltd,${cells(into, '2000.00')}`,
      `03/14/2026,Corner Cafe,${cells(out, '3.50')}`,
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 2000],
      [3.5, undefined],
    ]);
  });

  it('reads a side column past a total and a footer, and lets it beat a sign', async () => {
    const result = await parse('side-footer.csv', [
      'Date,Description,Amount,Type',
      '03/02/2026,ACME Store,45.10,debit',
      '03/03/2026,Card Payment Example,-500.00,credit',
      'Total,,-454.90,Total',
      'Generated by Example Bank,,,see terms',
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 500],
    ]);
  });

  it('keeps the sign when a Type column of letters means something else', async () => {
    const cards = await parse('type-letters.csv', [
      'Date,Description,Amount,Type',
      '03/02/2026,ACME Store,-45.10,C',
      '03/03/2026,Member One,12.00,C',
      '03/14/2026,Corner Cafe,-3.50,D',
    ]);
    const german = await parse('type-sh.csv', [
      'Date,Description,Amount,Type',
      '03/02/2026,ACME Store,-45.10,S',
      '03/03/2026,Payroll Example Ltd,2000.00,S',
      '03/14/2026,Corner Cafe,-80.00,H',
    ]);

    expect(cards.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 12],
      [3.5, undefined],
    ]);
    expect(german.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 2000],
      [80, undefined],
    ]);
  });

  it('lets DR and CR beat a sign, as the words do', async () => {
    const mixed = await parse('drcr-signed.csv', [
      'Date,Description,Amount,Dr/Cr',
      '03/02/2026,ACME Store,45.10,DR',
      '03/03/2026,Payroll Example Ltd,2000.00,CR',
      '03/04/2026,ACME Store,-45.10,CR',
      '03/14/2026,Corner Cafe,3.50,Dr.',
    ]);
    const card = await parse('drcr-card.csv', [
      'Date,Description,Amount,Dr/Cr',
      '03/02/2026,ACME Store,45.10,DR',
      '03/03/2026,Card Payment Example,-500.00,CR',
    ]);

    expect(mixed.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 2000],
      [undefined, 45.1],
      [3.5, undefined],
    ]);
    expect(card.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 500],
    ]);
  });

  it('reads a side column past a total that names its month', async () => {
    const result = await parse('side-total-month.csv', [
      'Date,Description,Amount,Type',
      '03/02/2026,ACME Store,45.10,debit',
      '03/03/2026,Payroll Example Ltd,2000.00,credit',
      'Total March 2026,,2045.10,Total',
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 2000],
    ]);
  });

  it('reads a side column as neither purpose nor payee', async () => {
    const result = await parse('side-first.csv', [
      'Date,Transaction Type,Amount,Description',
      '03/02/2026,Debit,45.10,ACME Store',
      '03/03/2026,Credit,2000.00,Payroll Example Ltd',
    ]);

    expect(result.transactions.map(t => [t.counterpartyName, t.debit, t.credit])).toEqual([
      ['ACME Store', 45.1, undefined],
      ['Payroll Example Ltd', undefined, 2000],
    ]);
  });

  it('reads a German Soll/Haben export', async () => {
    const result = await parse('soll-haben.csv', [
      'Datum;Buchungstext;Betrag;Soll/Haben',
      '02.03.2026;ACME Store;45,10;S',
      '03.03.2026;Payroll Example GmbH;2000,00;H',
    ]);

    expect(result.transactions.map(t => [day(t.transactionDate), t.debit, t.credit])).toEqual([
      [[2026, 3, 2], 45.1, undefined],
      [[2026, 3, 3], undefined, 2000],
    ]);
  });

  it('keeps a Type column of other words a plain column', async () => {
    const result = await parse('type.csv', [
      'Date,Description,Amount,Type',
      '03/02/2026,ACME Store,-45.10,POS',
      '03/03/2026,Payroll Example Ltd,2000.00,Transfer',
    ]);

    expect(result.transactions.map(t => [t.debit, t.credit])).toEqual([
      [45.1, undefined],
      [undefined, 2000],
    ]);
  });

  /** Writes raw bytes, for files saved in another encoding than UTF-8. */
  const parseBytes = (name: string, bytes: Uint8Array) => {
    const filePath = path.join(dir, name);
    fs.writeFileSync(filePath, bytes);
    return parser.parse(filePath);
  };
  const cp1251 = (text: string) =>
    Uint8Array.from(
      [...text].map(char => {
        const code = char.charCodeAt(0);
        // А..я are 0xC0..0xFF in Windows-1251.
        return code >= 0x410 && code <= 0x44f ? code - 0x410 + 0xc0 : code;
      }),
    );

  it('reads Windows-1251, Latin-1 and UTF-16 exports (#637)', async () => {
    const lines = ['Дата;Контрагент;Сумма', '02.03.2026;Магазин Пример;-10,00'];
    const cyrillic = await parseBytes('cp1251.csv', cp1251(lines.join('\n')));
    expect(cyrillic.transactions.map(t => [t.counterpartyName, t.debit])).toEqual([
      ['Магазин Пример', 10],
    ]);

    const latin = await parseBytes(
      'latin1.csv',
      Buffer.from('Date,Payee,Amount\n02.03.2026,Müller,-12.00', 'latin1'),
    );
    expect(latin.transactions[0].counterpartyName).toBe('Müller');

    const wide = await parseBytes(
      'utf16.csv',
      Uint8Array.from([0xff, 0xfe, ...Buffer.from('Date\tPayee\tAmount\n02.03.2026\tMüller\t-12.00', 'utf16le')]),
    );
    expect(wide.transactions.map(t => [t.counterpartyName, t.debit])).toEqual([['Müller', 12]]);
  });

  it('reads every date in a file with one day/month order', async () => {
    // 01/13 can only be month-first, so 01/05 in the same export is January 5th.
    const result = await parse('chase.csv', [
      'Transaction Date,Post Date,Description,Category,Type,Amount,Memo',
      '01/05/2026,01/06/2026,STARBUCKS,Food & Drink,Sale,-5.40,',
      '01/13/2026,01/14/2026,AMAZON,Shopping,Sale,-20.00,',
    ]);

    expect(result.transactions.map(t => day(t.transactionDate))).toEqual([
      [2026, 1, 5],
      [2026, 1, 13],
    ]);
  });

  it("falls back to the preset's order when every date reads both ways", async () => {
    const result = await parse('chase-ambiguous.csv', [
      'Transaction Date,Post Date,Description,Category,Type,Amount,Memo',
      '01/02/2026,01/03/2026,SHELL,Gas,Sale,-30.00,',
    ]);

    expect(day(result.transactions[0].transactionDate)).toEqual([2026, 1, 2]);
  });

  it('keeps day-first as the default for ambiguous files without a hint', async () => {
    const result = await parse('generic-ambiguous.csv', [
      'Date,Counterparty,Debit,Credit,Description',
      '01/02/2026,Shop,10.00,,Groceries',
    ]);

    expect(day(result.transactions[0].transactionDate)).toEqual([2026, 2, 1]);
  });

  it('reads a plain "Date, Description, Amount" file as no bank, with its own currency', async () => {
    const result = await parse('plain.csv', [
      'Date,Description,Amount,Currency',
      '03/04/2026,ACME Store,-25.00,EUR',
    ]);

    expect(result.metadata.institution).toBeUndefined();
    expect(result.metadata.currency).toBe('EUR');
    expect(result.transactions[0].currency).toBe('EUR');
    expect(result.transactions[0].counterpartyName).toBe('ACME Store');
    expect(day(result.transactions[0].transactionDate)).toEqual([2026, 4, 3]);
  });

  it('does not read a currency out of an ordinary word in a description', async () => {
    const result = await parse('plain-try.csv', [
      'Date,Description,Amount',
      '03/04/2026,Try Again Cafe,-25.00',
    ]);

    expect(result.metadata.currency).not.toBe('TRY');
    expect(result.transactions[0].currency).not.toBe('TRY');
  });

  it("lets a file's Currency column beat a bank preset's hint", async () => {
    const result = await parse('santander-eur.csv', [
      'Date,Description,Money In,Money Out,Currency',
      '03/04/2026,ACME Store,,25.00,EUR',
    ]);

    expect(result.metadata.institution).toBe('Santander UK');
    expect(result.metadata.currency).toBe('EUR');
    expect(result.transactions[0].currency).toBe('EUR');
  });

  it('reads a checking export whose Details column holds only DEBIT / CREDIT (#1575)', async () => {
    const result = await parse('chase-checking.csv', [
      'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
      'DEBIT,11/05/2026,ACME GROCERY #12,-12.00,DEBIT_CARD,100.00,',
      'CREDIT,11/06/2026,ACME PAYROLL,2500.00,ACH_CREDIT,2600.00,',
    ]);

    expect(result.metadata.institution).toBe('Chase (checking)');
    expect(result.metadata.currency).toBe('USD');
    expect(result.transactions).toEqual([
      expect.objectContaining({ counterpartyName: 'ACME GROCERY #12', debit: 12, currency: 'USD' }),
      expect.objectContaining({ counterpartyName: 'ACME PAYROLL', credit: 2500, currency: 'USD' }),
    ]);
    expect(day(result.transactions[0].transactionDate)).toEqual([2026, 11, 5]);
  });

  it('keeps a Description over a Details column of direction words in any bank (#1575)', async () => {
    const result = await parse('details-first.csv', [
      'Details,Date,Description,Amount',
      'DEBIT,2026-03-02,ACME Store - Wireless Buds,-12.50',
    ]);

    expect(result.transactions[0]).toEqual(
      expect.objectContaining({ counterpartyName: 'ACME Store - Wireless Buds', paymentPurpose: '' }),
    );
  });

  it('keeps a Details column that carries text even beside a Description (#1575)', async () => {
    const result = await parse('details-text.csv', [
      'Date,Details,Description,Amount',
      '2026-03-02,ACME Store - Wireless Buds,POS,-12.50',
    ]);

    expect(result.transactions[0].paymentPurpose).toBe('ACME Store - Wireless Buds');
  });

  it('still reads a Details column that carries the text when there is no Description', async () => {
    const result = await parse('details-only.csv', [
      'Date,Details,Amount',
      '2026-03-02,ACME Store - Wireless Buds,-12.50',
    ]);

    expect(result.transactions[0].paymentPurpose).toBe('ACME Store - Wireless Buds');
  });

  it('skips account details printed above the transaction table', async () => {
    const result = await parse('preamble.csv', [
      '﻿Account statement',
      'Account;DE00 1234 5678',
      'Period;01.01.2026 - 31.01.2026',
      '',
      'Date;Counterparty;Debit;Credit;Description',
      '05.01.2026;REWE;12,34;;Groceries',
      '13.01.2026;Employer;;2500,00;Salary',
    ]);

    expect(result.transactions).toEqual([
      expect.objectContaining({ counterpartyName: 'REWE', debit: 12.34 }),
      expect.objectContaining({ counterpartyName: 'Employer', credit: 2500 }),
    ]);
  });

  it('finds a known bank layout below a preamble', async () => {
    const result = await parse('sparkasse.csv', [
      'Kontoumsaetze;Girokonto',
      '',
      '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Beguenstigter/Zahlungspflichtiger";"Betrag";"Waehrung"',
      '"DE11";"05.01.26";"05.01.26";"LASTSCHRIFT";"Strom Januar";"Stadtwerke";"-61,50";"EUR"',
    ]);

    expect(result.metadata.institution).toBe('Sparkasse / DKB (CAMT-CSV)');
    expect(result.transactions).toEqual([
      expect.objectContaining({ counterpartyName: 'Stadtwerke', debit: 61.5, currency: 'EUR' }),
    ]);
    expect(day(result.transactions[0].transactionDate)).toEqual([2026, 1, 5]);
  });

  it('takes the statement period from the rows instead of today', async () => {
    const result = await parse('period.csv', [
      'Date,Counterparty,Debit,Credit,Description',
      '20.03.2024,B,5.00,,x',
      '15.03.2024,A,10.00,,x',
    ]);

    expect(day(result.metadata.dateFrom)).toEqual([2024, 3, 15]);
    expect(day(result.metadata.dateTo)).toEqual([2024, 3, 20]);
  });

  it('does not drop a first row whose text merely contains "date"', async () => {
    const result = await parse('update.csv', [
      'Date,Counterparty,Debit,Credit,Description',
      '15.03.2024,App Store,9.99,,Subscription update',
    ]);

    expect(result.transactions).toHaveLength(1);
  });

  it('reads no currency from a word in a row, and leaves it to the wallet and workspace (#675)', async () => {
    const parsed = await parse('no-currency.csv', [
      'Date,Description,Amount',
      '05/01/2026,Try Fitness,-30.00',
      '06/01/2026,TRY FITNESS CLUB - ACME Store refund of 12 USD,-12.50',
    ]);

    expect(parsed.metadata.currency).toBe('');
    expect(parsed.transactions.map(row => row.currency)).toEqual(['', '']);
  });

  it('takes a currency the file states above its table', async () => {
    const parsed = await parse('stated.csv', [
      'Account statement,EUR',
      'Date,Description,Amount',
      '05/01/2026,Try Fitness,-30.00',
    ]);

    expect(parsed.metadata.currency).toBe('EUR');
    expect(parsed.transactions[0].currency).toBe('EUR');
  });

  describe('a file that does not say money in or out (#1133)', () => {
    const failed = (parsed: { checks?: Array<{ code: string; passed: boolean }> }) =>
      (parsed.checks ?? []).filter(check => !check.passed).map(check => check.code);

    it('fails the sides check when every amount is unsigned and no column gives the side', async () => {
      const parsed = await parse('unsigned.csv', [
        'Date,Description,Amount,Kind',
        '03/02/2026,ACME Store,45.10,purchase',
        '03/03/2026,Payroll Example Ltd,2000.00,salary',
        '03/14/2026,Corner Cafe,3.50,purchase',
      ]);

      expect(failed(parsed)).toEqual(['amount_sides']);
    });

    it('passes it when one amount carries a sign', async () => {
      const parsed = await parse('signed.csv', [
        'Date,Description,Amount',
        '03/02/2026,ACME Store,-45.10',
        '03/03/2026,Payroll Example Ltd,2000.00',
      ]);

      expect(failed(parsed)).toEqual([]);
    });

    it('passes it when every amount carries an explicit plus: the file gives the sign', async () => {
      const parsed = await parse('plus.csv', [
        'Date,Description,Amount',
        '03/01/2026,Transfer from checking,+100.00',
        '03/31/2026,Interest,+0.42',
      ]);

      expect(failed(parsed)).toEqual([]);
    });

    it('passes a money-in-only file whose side column says credit on every row', async () => {
      const parsed = await parse('deposits.csv', [
        'Date,Description,Amount,Type',
        '03/01/2026,Transfer from checking,100.00,credit',
        '03/31/2026,Interest,0.42,credit',
      ]);

      expect(failed(parsed)).toEqual([]);
    });

    it('passes it when a side column says the side', async () => {
      const parsed = await parse('sided.csv', [
        'Date,Description,Amount,Transaction Type',
        '03/02/2026,ACME Store,45.10,debit',
        '03/03/2026,Payroll Example Ltd,2000.00,credit',
      ]);

      expect(failed(parsed)).toEqual([]);
      expect(parsed.transactions.map(t => t.debit ?? 0)).toEqual([45.1, 0]);
    });
  });

  describe('a card export that prints purchases plus and payments minus', () => {
    const purchase = 'ACME Store - Wireless Buds';
    const refund = 'ACME Store - Wireless Buds refund';
    const payment = 'Payment - Thank You';
    const sides = (parsed: Awaited<ReturnType<typeof parse>>) =>
      parsed.transactions.map(row => [row.counterpartyName, row.debit, row.credit]);
    const expected = [
      [purchase, 12.5, undefined],
      [refund, undefined, 12.5],
      [payment, undefined, 300],
    ];

    it('reads American Express payments and refunds as money in', async () => {
      const parsed = await parse('amex.csv', [
        'Date,Description,Card Member,Account #,Amount',
        `03/02/2026,${purchase},MEMBER ONE,-11111,12.50`,
        `03/05/2026,${refund},MEMBER ONE,-11111,-12.50`,
        `03/20/2026,${payment},MEMBER ONE,-11111,-300.00`,
      ]);

      expect(parsed.metadata.institution).toBe('American Express');
      expect(sides(parsed)).toEqual(expected);
      expect(parsed.checks ?? []).toEqual([]);
    });

    it('reads an Apple Card export', async () => {
      const parsed = await parse('apple-card.csv', [
        'Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By',
        `03/02/2026,03/03/2026,ACME STORE 0001 EXAMPLE CITY,${purchase},Other,Purchase,12.50,Member One`,
        `03/05/2026,03/05/2026,ACME STORE REFUND,${refund},Other,Credit,-12.50,Member One`,
        `03/20/2026,03/20/2026,ACH DEPOSIT INTERNET TRANSFER,${payment},Payment,Payment,-300.00,Member One`,
      ]);

      expect(parsed.metadata.institution).toBe('Apple Card');
      expect(parsed.metadata.currency).toBe('USD');
      expect(sides(parsed)).toEqual(expected);
      expect(parsed.transactions[0].paymentPurpose).toBe('ACME STORE 0001 EXAMPLE CITY');
      expect(day(parsed.transactions[1].transactionDate)).toEqual([2026, 3, 5]);
      expect(parsed.checks ?? []).toEqual([]);
    });

    it('reads a Discover export', async () => {
      const parsed = await parse('discover.csv', [
        'Trans. Date,Post Date,Description,Amount,Category',
        `03/02/2026,03/03/2026,${purchase},12.50,Merchandise`,
        `03/05/2026,03/05/2026,${refund},-12.50,Payments and Credits`,
        `03/20/2026,03/20/2026,${payment},-300.00,Payments and Credits`,
      ]);

      expect(parsed.metadata.institution).toBe('Discover');
      expect(sides(parsed)).toEqual(expected);
      expect(parsed.transactions[0].paymentPurpose).toBe('Merchandise');
      expect(parsed.checks ?? []).toEqual([]);
    });
  });
});
