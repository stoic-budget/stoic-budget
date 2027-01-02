import type { PdfTextRow } from '@/common/utils/pdf-parser.util';
import {
  isBalanceTableHeader,
  readHeaderRow,
} from '@/modules/parsing/helpers/pdf-layout-header-row.helper';
import { readLayoutTransactions } from '@/modules/parsing/helpers/pdf-layout-table.helper';
import { joinStackedHeaders } from '@/modules/parsing/helpers/pdf-layout-stacked-header.helper';
import {
  closingBalanceFromRows,
  openingBalanceFromRows,
  splitByAccount,
  toParsedTransactions,
} from '@/modules/parsing/helpers/pdf-layout-transactions.helper';

/** A word is [text, x]; width is 5pt per character, height 8pt. */
type Word = [string, number];

const row = (y: number, words: Word[], page = 1, top = y): PdfTextRow => ({
  page,
  y,
  text: words.map(([text]) => text).join(' '),
  items: words.map(([text, x]) => ({ text, x, y: top, width: text.length * 5, height: 8, page })),
});

// Right edges: Withdrawal 340, Deposit 430, Balance 520.
const header = row(100, [
  ['Date', 40],
  ['Description', 110],
  ['Withdrawal', 290],
  ['Deposit', 395],
  ['Balance', 485],
]);

describe('pdf-layout-table.helper', () => {
  it('joins a heading wrapped onto a second line when that gives the balance its column', () => {
    const top = row(100, [['Datum', 40], ['Popis', 170], ['transakce', 200], ['Částka', 430], ['Účetní', 520]]);
    const bottom = row(109, [['zůstatek', 516]]);
    const [joined] = joinStackedHeaders([top, bottom]);
    expect(readHeaderRow(joined)?.map(column => column.role)).toEqual([
      'date',
      'description',
      'amount',
      'balance',
    ]);
  });

  it('reads money in and out in columns of their own, "Připsáno" and "Odepsáno"', () => {
    const columns = readHeaderRow(
      row(100, [['Datum', 40], ['Označení', 130], ['operace', 175], ['Připsáno', 430], ['Odepsáno', 510]]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'credit', 'debit']);
  });

  it.each([
    [[['Datum', 40], ['Popis', 110], ['Příjem', 430], ['Výdaj', 510]], ['date', 'description', 'credit', 'debit']],
    [[['Datum', 40], ['Popis', 110], ['Kredit', 430], ['Debet', 510]], ['date', 'description', 'credit', 'debit']],
    [[['Datum', 40], ['splatnosti', 70], ['Zpráva', 150], ['pro', 185], ['příjemce', 205], ['Objem', 430], ['Měna', 500]], ['date', 'description', 'amount', 'other']],
    [[['Splatnost', 40], ['Název', 150], ['Částka', 500]], ['date', 'counterparty', 'amount']],
    [[['Datum', 40], ['Příjemce', 110], ['Zpráva', 250], ['Částka', 500]], ['date', 'counterparty', 'description', 'amount']],
    [[['Datum', 40], ['valuty', 70], ['Poznámka', 150], ['Částka', 430], ['Měna', 500]], ['date', 'description', 'amount', 'other']],
  ] as [[string, number][], string[]][])('reads the Czech header %j', (words, roles) => {
    expect(readHeaderRow(row(100, words))?.map(column => column.role)).toEqual(roles);
  });

  it('reads the German ledger header: "Soll" is money out, "Haben" money in, "Saldo" the balance (#1769)', () => {
    const columns = readHeaderRow(
      row(100, [['Buchungstag', 40], ['Verwendungszweck', 110], ['Soll', 340], ['Haben', 405], ['Saldo', 495]]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'debit', 'credit', 'balance']);
  });

  it('reads "Buchungsdatum" as the date and "Wertstellung" as the value date (#1769)', () => {
    const columns = readHeaderRow(
      row(100, [['Buchungsdatum', 40], ['Wertstellung', 110], ['Verwendungszweck', 180], ['Soll', 340], ['Haben', 405], ['Saldo', 495]]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'otherDate', 'description', 'debit', 'credit', 'balance']);
  });

  it.each([
    [[['Soll', 420], ['/', 440], ['Haben', 447]]],
    [[['Soll / Haben', 420]]],
  ] as [[string, number][]][])(
    'reads %j, one S/H marker column, as neither money in nor out (#1769)',
    marker => {
      const columns = readHeaderRow(
        row(100, [['Buchungstag', 40], ['Verwendungszweck', 110], ['Betrag', 340], ...marker, ['Saldo', 495]]),
      );
      expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'amount', 'other', 'balance']);
    },
  );

  it.each([
    [[['Betrag', 340], ['Soll', 373], ['/', 396], ['Haben', 403]]],
    [[['Betrag', 340], ['Soll / Haben', 373]]],
    [[['Soll', 340], ['/', 363], ['Haben', 370]]],
    [[['Umsatz', 340], ['Soll / Haben', 373]]],
  ] as [string, number][][][])(
    'reads %j, the one heading of the money, as the amount column (#1769)',
    amount => {
      const columns = readHeaderRow(
        row(100, [['Buchungstag', 40], ['Verwendungszweck', 110], ...amount, ['Saldo', 495]]),
      );
      expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'amount', 'balance']);
    },
  );

  it('takes a summary box of opening and closing balance around money in and out for no header', () => {
    const box = row(780, [
      ['Počáteční', 40],
      ['zůstatek', 90],
      ['Připsáno', 200],
      ['Odepsáno', 300],
      ['Konečný', 400],
      ['zůstatek', 445],
    ]);
    expect(readHeaderRow(box)).toBeNull();
  });

  it("reads the Slovak list's headings glued as mBank prints them", () => {
    const columns = readHeaderRow(
      row(100, [['Dátumoperácie', 40], ['Opisoperácie', 120], ['Suma', 500]]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'amount']);
  });

  it('keeps two headings apart even when only a few points separate them', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Détails', 40],
        ['Chèques', 270],
        ['et', 310],
        ['débits', 322],
        ['Dépôts', 358],
        ['et', 392],
        ['crédits', 404],
        ['($)', 441],
        ['Solde', 520],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['description', 'debit', 'credit', 'balance']);
    expect(columns?.[2].x1).toBe(456);
  });

  it('reads Withdrawals, Deposits and Balance alone as a header: the date and text sit left of them', () => {
    const transactions = readLayoutTransactions([
      row(100, [['WITHDRAWALS', 290], ['DEPOSITS', 390], ['BALANCE', 485]]),
      row(120, [['01', 40], ['AUG', 52], ['23', 70], ['Balance', 110], ['Forward', 150], ['116.61', 490]]),
      row(140, [['01', 40], ['AUG', 52], ['23', 70], ['Cheque', 110], ['310.00', 310], ['-193.39', 485]]),
      row(149, [['4309', 125]]),
      row(170, [['02', 40], ['AUG', 52], ['23', 70], ['Deposit', 110], ['500.00', 400], ['306.61', 490]]),
    ]);
    expect(transactions.map(t => [t.dateText, t.description, t.debit, t.credit])).toEqual([
      ['01 AUG 23', 'Cheque 4309', 310, undefined],
      ['02 AUG 23', 'Deposit', undefined, 500],
    ]);
  });

  it("reads amounts grouped by an apostrophe in every column (#1139)", () => {
    const transactions = readLayoutTransactions([
      header,
      row(120, [['01.03.2026', 40], ['ACME', 110], ['Store', 135], ["1'234.56", 300], ["8'765.44", 480]]),
      row(140, [['02.03.2026', 40], ['ACME', 110], ['Cafe', 135], ['3.50', 320], ["8'761.94", 480]]),
      row(160, [['03.03.2026', 40], ['Member', 110], ['One', 145], ["5'000.00", 390], ["13'761.94", 475]]),
    ]);
    expect(transactions.map(t => [t.description, t.debit, t.credit, t.balance])).toEqual([
      ['ACME Store', 1234.56, undefined, 8765.44],
      ['ACME Cafe', 3.5, undefined, 8761.94],
      ['Member One', undefined, 5000, 13761.94],
    ]);
  });

  it('needs all three money headings to read a header without date or text', () => {
    expect(readHeaderRow(row(50, [['Withdrawals', 290], ['Deposits', 390]]))).toBeNull();
    expect(readHeaderRow(row(50, [['Deposits', 290], ['Balance', 390], ['Total', 450]]))).toBeNull();
  });

  it('does not take a summary line for a header', () => {
    expect(readHeaderRow(row(50, [['Previous', 40], ['Balance', 90], ['1,000.00', 300]]))).toBeNull();
  });

  it('reads "Activity" as the description, right of the amount', () => {
    const rows = [
      row(100, [
        ['Date', 40],
        ['Amount', 100],
        ['Activity', 160],
      ]),
      row(120, [
        ['Aug', 40],
        ['30', 60],
        ['-12.50', 110],
        ['ACME', 160],
        ['Store', 190],
      ]),
    ];
    const transactions = readLayoutTransactions(rows);
    expect(transactions.map(t => [t.dateText, t.description, t.amount])).toEqual([
      ['Aug 30', 'ACME Store', -12.5],
    ]);
  });

  it('reads Payments and Receipts, and a balance set past the right edge of its heading', () => {
    const rows = [
      row(100, [
        ['DATE', 40],
        ['PARTICULARS', 110],
        ['PAYMENTS', 250],
        ['RECEIPTS', 340],
        ['BALANCE', 440],
      ]),
      // Balance figures end 44pt right of "BALANCE" (440-475), starting under it.
      row(120, [['04SEP23', 40], ['ACME', 110], ['PAYROLL', 140], ['83,187.50', 335], ['1,554,983.87', 459]]),
      row(132, [['17SEP23', 40], ['ACME', 110], ['STORE', 140], ['50,005.00', 245], ['1,504,978.87', 459]]),
    ];
    expect(readLayoutTransactions(rows).map(({ description, debit, credit, balance }) => ({ description, debit, credit, balance }))).toEqual([
      { description: 'ACME PAYROLL', debit: undefined, credit: 83187.5, balance: 1554983.87 },
      { description: 'ACME STORE', debit: 50005, credit: undefined, balance: 1504978.87 },
    ]);
  });

  it('leaves out a reference column set apart left of the date, and reads the rows after it', () => {
    const rows = [
      row(100, [
        ['Reference', 40],
        ['Number', 90],
        ['Trans', 140],
        ['Date', 170],
        ['Post', 200],
        ['Date', 225],
        ['Description', 260],
        ['Amount', 430],
      ]),
      row(120, [['P0000000AB0000001', 40], ['07/09', 145], ['07/10', 200], ['ACME', 260], ['Store', 285], ['8.17', 440]]),
    ];
    expect(readLayoutTransactions(rows).map(t => [t.dateText, t.description, t.amount])).toEqual([
      ['07/10', 'ACME Store', 8.17],
    ]);
  });

  it('reads multi-line descriptions and the side of each amount', () => {
    const transactions = readLayoutTransactions([
      header,
      row(120, [['Balance', 110], ['Brought', 150], ['Forward', 190], ['1,000.00', 480]]),
      row(140, [['01/02/2025', 40], ['ACME', 110], ['Store', 135], ['12.50', 315], ['987.50', 490]]),
      row(149, [['Wireless', 110], ['Buds', 155]]),
      row(170, [['15/02/2025', 40], ['Salary', 110], ['100.00', 400], ['1,087.50', 480]]),
      row(190, [['Balance', 110], ['Carried', 150], ['Forward', 190], ['12.50', 315], ['1,087.50', 480]]),
      row(199, [['Thank', 110], ['you', 140]]),
    ]);

    expect(transactions.map(({ description, debit, credit, balance }) => ({ description, debit, credit, balance }))).toEqual([
      { description: 'ACME Store Wireless Buds', debit: 12.5, credit: undefined, balance: 987.5 },
      { description: 'Salary', debit: undefined, credit: 100, balance: 1087.5 },
    ]);
    expect(openingBalanceFromRows(transactions)).toBe(1000);
  });

  it('reads year-first dates, as Hong Kong statements print them', () => {
    // Right edges: Deposit 373, Withdrawal 464, Balance in Original Currency 599.
    const transactions = readLayoutTransactions([
      row(100, [
        ['Date', 61],
        ['Transaction', 109],
        ['Details', 151],
        ['Deposit', 338],
        ['Withdrawal', 414],
        ['Balance', 467],
        ['in', 504],
        ['Original', 516],
        ['Currency', 559],
      ]),
      row(115, [['2020/09/30', 61], ['Balance', 109], ['Brought', 147], ['Forward', 185], ['1,000.00', 559]]),
      row(128, [['2020/10/05', 61], ['ACME', 109], ['Store', 134], ['12.50', 439], ['987.50', 569]]),
      row(141, [['2020/10/20', 61], ['Salary', 109], ['100.00', 343], ['1,087.50', 559]]),
      row(154, [['2020/10/31', 61], ['Balance', 109], ['Carried', 147], ['Forward', 185], ['1,087.50', 559]]),
    ]);

    expect(transactions.map(({ dateText, debit, credit, balance }) => ({ dateText, debit, credit, balance }))).toEqual([
      { dateText: '2020/10/05', debit: 12.5, credit: undefined, balance: 987.5 },
      { dateText: '2020/10/20', debit: undefined, credit: 100, balance: 1087.5 },
    ]);
    const [shop] = toParsedTransactions(transactions, 'mdy', new Date(2020, 9, 31), 'HKD', false);
    expect(shop.transactionDate).toEqual(new Date(2020, 9, 5));
  });

  it('skips dated balance lines and keeps what the dated row itself says', () => {
    const transactions = readLayoutTransactions([
      header,
      row(120, [['01/02/2025', 40], ['Beginning', 110], ['Balance', 160], ['1,000.00', 480]]),
      row(140, [['01/02/2025', 40], ['Card', 110], ['Purchase', 135], ['12.50', 315], ['987.50', 490]]),
      row(149, [['ACME', 110], ['Store', 135]]),
      row(160, [['Example', 110], ['Town', 155]]),
      row(180, [['28/02/2025', 40], ['Ending', 110], ['Balance', 150], ['987.50', 490]]),
      row(189, [['Thank', 110], ['you', 140]]),
    ]);

    expect(transactions.map(({ firstLine, description }) => ({ firstLine, description }))).toEqual([
      { firstLine: 'Card Purchase', description: 'Card Purchase ACME Store Example Town' },
    ]);
    expect(openingBalanceFromRows(transactions)).toBe(1000);
  });

  it('reads a row whose text wraps around the amounts printed at its middle', () => {
    // Lines of one cell are 5pt apart, under the 8pt line height; rows are 15pt apart.
    const transactions = readLayoutTransactions([
      header,
      row(120, [['01/02/2025', 40], ['ACME', 110], ['Store', 135], ['12.50', 315], ['987.50', 490]]),
      row(135, [['Online', 110], ['Transfer', 145]]),
      row(140, [['02/02/2025', 40], ['100.00', 400], ['1,087.50', 480]]),
      row(145, [['Salary', 110], ['Example', 145]]),
      row(160, [['03/02/2025', 40], ['Card', 110], ['Payment', 135]]),
      row(170, [['ACME', 110], ['Store', 135], ['7.50', 320], ['1,080.00', 480]]),
      row(180, [['Effective', 110], ['03/02/2025', 160]]),
    ]);

    expect(transactions.map(({ description, debit, credit }) => ({ description, debit, credit }))).toEqual([
      { description: 'ACME Store', debit: 12.5, credit: undefined },
      { description: 'Online Transfer Salary Example', debit: undefined, credit: 100 },
      { description: 'Card Payment ACME Store Effective 03/02/2025', debit: 7.5, credit: undefined },
    ]);
  });

  it('keeps zero-amount lines as description, as card statements print them', () => {
    const transactions = readLayoutTransactions([
      header,
      row(140, [['09/01', 40], ['ACME', 110], ['Store', 135], ['12.50', 315]]),
      row(149, [['REF:', 110], ['000001', 135], ['0.00', 320]]),
    ]);
    expect(transactions[0].description).toBe('ACME Store REF: 000001');
  });

  it('separates a footer laid over the last row and does not take it as text', () => {
    const lastRow = row(700, [['28/02/2025', 40], ['ACME', 110], ['Store', 135], ['12.50', 315]], 1, 700.7);
    const footer = row(700, [['No', 38], ['rights', 60], ['reserved', 150]]);
    const transactions = readLayoutTransactions([
      header,
      { ...lastRow, items: [...lastRow.items, ...footer.items] },
      row(709, [['Example', 40], ['Bank', 80], ['Scheme', 115]]),
    ]);
    expect(transactions.map(t => t.description)).toEqual(['ACME Store']);
  });

  it("reads a line of text and money under a row as the same day's next payment", () => {
    // The date is printed once per day; the day's balance only on its last row.
    const transactions = readLayoutTransactions([
      header,
      row(120, [['01', 40], ['Sep', 52], ['Start', 110], ['balance', 140], ['1,000.00', 480]]),
      row(140, [['06', 40], ['Sep', 52], ['ACME', 110], ['Store', 135], ['57.77', 315]]),
      row(150, [['ACME', 110], ['Cafe', 135], ['28.27', 315], ['913.96', 490]]),
      row(160, [['Refund', 110], ['ACME', 145], ['10.00', 405], ['923.96', 490]]),
      row(170, [['On', 110], ['05', 125], ['Sep', 137]]),
      row(180, [['Total', 110], ['86.04', 315], ['10.00', 405]]),
    ]);

    expect(
      transactions.map(({ dateText, description, debit, credit, balance }) => ({
        dateText,
        description,
        debit,
        credit,
        balance,
      })),
    ).toEqual([
      { dateText: '06 Sep', description: 'ACME Store', debit: 57.77, credit: undefined, balance: undefined },
      { dateText: '06 Sep', description: 'ACME Cafe', debit: 28.27, credit: undefined, balance: 913.96 },
      { dateText: '06 Sep', description: 'Refund ACME On 05 Sep', debit: undefined, credit: 10, balance: 923.96 },
    ]);
  });

  it('opens no row at a date wrapped into the description with the balance printed again', () => {
    const transactions = readLayoutTransactions([
      header,
      row(140, [['08', 40], ['Sep', 52], ['ACME', 110], ['Store', 135], ['On', 160], ['38.18', 315], ['961.82', 490]]),
      row(150, [['07', 110], ['Sep', 122], ['961.82', 490]]),
      row(160, [['ACME', 110], ['Cafe', 135], ['32.90', 315], ['928.92', 490]]),
    ]);

    expect(transactions.map(({ dateText, description, debit }) => ({ dateText, description, debit }))).toEqual([
      { dateText: '08 Sep', description: 'ACME Store On', debit: 38.18 },
      { dateText: '08 Sep', description: 'ACME Cafe', debit: 32.9 },
    ]);
  });

  it('stops a description at a note that carries money', () => {
    const transactions = readLayoutTransactions([
      header,
      row(140, [['01/02/2025', 40], ['ACME', 110], ['12.50', 315]]),
      row(150, [['Account', 110], ['fee:', 150], ['3,00', 175], ['$', 196]]),
    ]);
    expect(transactions[0].description).toBe('ACME');
  });

  it('files each table under the account heading printed above it', () => {
    const transactions = readLayoutTransactions([
      row(80, [['EUR', 40], ['Current', 60], ['Account', 100], ['—', 140], ['000-0001', 150]]),
      header,
      row(140, [['01/02/2025', 40], ['ACME', 110], ['12.50', 315], ['987.50', 490]]),
      row(160, [['Total', 110], ['12.50', 315]]),
      row(200, [['USD', 40], ['Savings', 60], ['Account', 100], ['—', 140], ['000-0002', 150]]),
      header,
      row(240, [['02/02/2025', 40], ['Salary', 110], ['100.00', 400], ['1,100.00', 480]]),
      row(300, [['USD', 40], ['Savings', 60], ['Account', 100], ['—', 140], ['000-0002', 150]], 2),
      row(340, [['03/02/2025', 40], ['ACME', 110], ['10.00', 315], ['1,090.00', 480]], 2),
    ]);

    const groups = splitByAccount(transactions);
    expect(groups.map(group => [group[0].account, group.length])).toEqual([
      [{ accountNumber: '000-0001', currency: 'EUR' }, 1],
      [{ accountNumber: '000-0002', currency: 'USD' }, 2],
    ]);
  });

  it('files the rows before the only account heading under that account', () => {
    const transactions = readLayoutTransactions([
      header,
      row(120, [['01/02/2025', 40], ['ACME', 110], ['12.50', 315]]),
      row(300, [['Account', 40], ['number:', 90], ['12-34567', 140]]),
      header,
      row(320, [['02/02/2025', 40], ['ACME', 110], ['5.00', 315]]),
    ]);
    expect(splitByAccount(transactions).map(group => group.length)).toEqual([2]);
  });

  it('reads "transfer to account <number>" under a row as its text, not a new account', () => {
    const transactions = readLayoutTransactions([
      header,
      row(140, [['01/02/2025', 40], ['Transfer', 110], ['12.50', 315]]),
      row(149, [['to', 110], ['account', 125], ['1234-5678', 165]]),
    ]);
    expect(transactions[0].description).toBe('Transfer to account 1234-5678');
    expect(splitByAccount(transactions)).toHaveLength(1);
  });

  it('turns a card charge into a debit and a payment into a credit', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Date', 40], ['Description', 110], ['Amount', 400]]),
      row(140, [['09/13', 40], ['ACME', 110], ['12.50', 405]]),
      row(160, [['09/14', 40], ['Payment', 110], ['-5.00', 405]]),
    ]);
    const parsed = toParsedTransactions(transactions, 'mdy', new Date(2025, 8, 30), 'USD', true);
    expect(parsed.map(({ debit, credit }) => ({ debit, credit }))).toEqual([
      { debit: 12.5, credit: undefined },
      { debit: undefined, credit: 5 },
    ]);
    expect(parsed[0].transactionDate.getMonth()).toBe(8);
  });
  it('takes a header of dates and balances for a summary, and a lone BALANCE for none', () => {
    expect(isBalanceTableHeader(row(50, [['Date', 40], ['Balance', 150], ['Date', 300], ['Balance', 400]]))).toBe(true);
    expect(isBalanceTableHeader(row(50, [['BALANCE', 400]]))).toBe(false);
    expect(isBalanceTableHeader(row(50, [['Date', 40], ['Details', 100], ['Balance', 400]]))).toBe(false);
  });

  it('reads a numbered table with one signed column under Deposits over Withdrawals', () => {
    const transactions = readLayoutTransactions([
      row(100, [['No.', 20], ['Date', 50], ['Operation', 200], ['type', 250], ['Deposits', 400], ['(CR)', 450]]),
      row(109, [['Operation', 200], ['details', 250], ['Withdrawals', 400]]),
      row(130, [['1', 20], ['.', 26], ['26.10.2021', 50], ['MAINTENANCE', 200], ['FEE', 270], ['-25.00', 420], ['PLN', 455]]),
      row(139, [['ref-1', 200]]),
      row(160, [['2', 20], ['.', 26], ['22.10.2021', 50], ['SALARY', 200], ['100.00', 420], ['PLN', 455]]),
    ]);
    expect(transactions.map(({ dateText, amount, description }) => [dateText, amount, description])).toEqual([
      ['26.10.2021', -25, 'MAINTENANCE FEE ref-1'],
      ['22.10.2021', 100, 'SALARY'],
    ]);
  });

  it('reads balances suffixed cr or dr in lower case, after a year printed on a line of its own', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Posting', 40], ['Transaction', 110], ['Details', 170], ['Debit', 300], ['Credit', 370], ['Balance', 450]]),
      row(109, [['Date', 40]]),
      row(130, [['2025', 40]]),
      row(150, [['02-Mar', 40], ['Opening', 110], ['Balance', 150], ['1.95', 455], ['cr', 485]]),
      row(170, [['05-Mar', 40], ['ACME', 110], ['Store', 135], ['12.50', 305], ['10.55', 455], ['dr', 485]]),
      row(190, [['09-Mar', 40], ['ACME', 110], ['Payroll', 135], ['100.00', 375], ['89.45', 460], ['cr', 485]]),
    ]);
    expect(
      transactions.map(({ dateText, debit, credit, balance, description }) => [
        dateText,
        debit,
        credit,
        balance,
        description,
      ]),
    ).toEqual([
      ['05-Mar', 12.5, undefined, -10.55, 'ACME Store'],
      ['09-Mar', undefined, 100, 89.45, 'ACME Payroll'],
    ]);
  });

  it('reads "Deb Amt" and "Credit Amt" as the debit and credit columns', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Date', 40], ['Description', 90], ['Ref', 230], ['Details', 270], ['Deb', 350], ['Amt', 375], ['Credit', 410], ['Amt', 445], ['Balance', 490]]),
      row(120, [['DEC', 40], ['10', 62], ['PAY', 90], ['1011', 230], ['TRANSFER', 270], ['20,035.51', 420], ['170,524.14', 500]]),
      row(140, [['DEC', 40], ['15', 62], ['CASH', 90], ['0000', 230], ['TERMINAL', 270], ['10,000.00', 350], ['160,524.14', 500]]),
    ]);
    expect(transactions.map(({ debit, credit, balance }) => [debit, credit, balance])).toEqual([
      [undefined, 20035.51, 170524.14],
      [10000, undefined, 160524.14],
    ]);
  });

  it('reads a sign spaced from the figure, and drops a category column from the text', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Date', 40], ['Description', 90], ['Category', 300], ['Amount', 400], ['Balance', 490]]),
      row(120, [['Jul', 40], ['3', 62], ['Deposit', 90], ['from', 130], ['ACME', 160], ['Credit', 300], ['+', 395], ['$0.05', 405], ['$1,500.05', 490]]),
      row(140, [['Jul', 40], ['10', 62], ['Withdrawal', 90], ['from', 150], ['ACME', 180], ['Debit', 300], ['-', 385], ['$200.26', 395], ['$1,299.79', 490]]),
    ]);
    expect(transactions.map(({ amount, balance, description }) => [amount, balance, description])).toEqual([
      [0.05, 1500.05, 'Deposit from ACME'],
      [-200.26, 1299.79, 'Withdrawal from ACME'],
    ]);
  });

  it('gives a second date its own heading when its name wraps, and stops at a line of End', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Posting', 40], ['Date', 70], ['Transaction', 100], ['Description', 175], ['Money', 330], ['In', 360], ['Money', 400], ['Out', 430], ['Balance', 490]]),
      row(109, [['Date', 100]]),
      row(130, [['11/01/2020', 40], ['10/01/2020', 100], ['ACME', 175], ['Store', 205], ['500.00', 425], ['9', 490], ['394.22', 500]]),
      row(150, [['End', 40]]),
      row(170, [['Date', 40], ['Description', 100], ['Amount', 400]]),
      row(190, [['08/02/2020', 40], ['Pending', 100], ['Item', 140], ['226.49', 420]]),
    ]);
    expect(transactions.map(({ dateText, debit, description }) => [dateText, debit, description])).toEqual([
      ['11/01/2020', 500, 'ACME Store'],
    ]);
  });

  it('reads bare amounts as money out where money in carries a plus, and a Fee column as no text', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Date', 40], ['Description', 90], ['Details', 200], ['Fee', 330], ['Amount', 400]]),
      row(120, [['Apr', 40], ['3', 62], ['From', 90], ['Example', 120], ['Bank', 160], ['Transfer', 200], ['$0.00', 322], ['+', 405], ['$400.00', 415]]),
      row(140, [['Apr', 40], ['3', 62], ['To', 90], ['Example', 105], ['Person', 145], ['Payment', 200], ['$0.00', 322], ['$375.00', 418]]),
    ]);
    expect(transactions.map(({ amount, description }) => [amount, description])).toEqual([
      [400, 'From Example Bank Transfer'],
      [-375, 'To Example Person Payment'],
    ]);
  });

  it('reads "Posted" as the date heading, with "Date" printed over it', () => {
    const columns = readHeaderRow(
      row(100, [['Posted', 40], ['Description', 110], ['Debits', 300], ['Credits', 380], ['Balance', 470]]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'debit', 'credit', 'balance']);
  });

  it('does not add an "Ending Balance" line under the last row to that row', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Date', 40], ['Description', 90], ['Amount', 400], ['Balance', 490]]),
      row(120, [['03/31', 40], ['Monthly', 90], ['Service', 130], ['Fee', 170], ['-4.95', 420], ['12,274.35', 490]]),
      row(133, [['Ending', 90], ['Balance', 130], ['$12,274.35', 490]]),
    ]);
    expect(transactions.map(({ amount, description }) => [amount, description])).toEqual([
      [-4.95, 'Monthly Service Fee'],
    ]);
  });

  it('keeps "(continued on next page)" out of the last row, and gives an undated row the date above it', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Date', 40], ['Description', 90], ['Withdrawals', 300], ['Deposits', 380], ['Balance', 470]]),
      row(120, [['Dec', 40], ['1', 62], ['RETAIL', 90], ['PURCHASE', 130], ['8.77', 330], ['3,093.51', 480]]),
      row(133, [['EXAMPLE', 90], ['CAFE', 130]]),
      row(153, [['RETAIL', 90], ['PURCHASE', 130], ['2.30', 330], ['3,091.21', 480]]),
      row(166, [['EXAMPLE', 90], ['BAKERY', 130]]),
      row(186, [['(continued', 400], ['on', 440], ['next', 455], ['page)', 475]]),
    ]);
    expect(transactions.map(({ dateText, debit, description }) => [dateText, debit, description])).toEqual([
      ['Dec 1', 8.77, 'RETAIL PURCHASE EXAMPLE CAFE'],
      ['Dec 1', 2.3, 'RETAIL PURCHASE EXAMPLE BAKERY'],
    ]);
  });

  it('reads a section heading that shares its line with a block on the right, and stops at a daily balance list', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Withdrawals', 40], ['&', 100], ['Debits', 110], ['**', 145], ['Total', 400], ['Withdrawals', 430], ['&', 490], ['Debits', 500]]),
      row(112, [['Date', 40], ['Amount', 90], ['Description', 170]]),
      row(130, [['11/01', 40], ['147.00', 95], ['EXAMPLE', 170], ['BAR', 215]]),
      row(145, [['Other', 40], ['Withdrawals', 70], ['&', 130], ['Debits', 140]]),
      row(160, [['11/02', 40], ['289.44', 95], ['EXAMPLE', 170], ['UTILITY', 215]]),
      row(190, [['Deposits', 40], ['&', 90], ['Credits', 100]]),
      row(205, [['11/03', 40], ['500.00', 95], ['EXAMPLE', 170], ['PAYER', 215]]),
      row(235, [['Daily', 40], ['Balance', 75], ['Current', 400], ['Balance', 440]]),
      row(250, [['Date', 40], ['Balance', 90], ['Date', 200], ['Balance', 250]]),
      row(265, [['11/01', 40], ['14,349.13', 90], ['11/10', 200], ['17,251.95', 250]]),
    ]);
    expect(transactions.map(({ dateText, debit, credit }) => [dateText, debit, credit])).toEqual([
      ['11/01', 147, undefined],
      ['11/02', 289.44, undefined],
      ['11/03', undefined, 500],
    ]);
  });

  it('does not take a summary line "Deposits  $2,869.18" for a section heading', () => {
    const transactions = readLayoutTransactions([
      row(80, [['Deposits', 40], ['$2,869.18', 400]]),
      row(100, [['Date', 40], ['Description', 90], ['Amount', 400]]),
      row(120, [['12/31', 40], ['EXAMPLE', 90], ['SHOP', 140], ['-$49.00', 405]]),
    ]);
    expect(transactions.map(({ amount }) => amount)).toEqual([-49]);
  });

  describe('tables printed tight', () => {
    // Lines a line height apart sit within a wrapped cell's gap, header or not.
    const amountHeader = row(100, [['Date', 40], ['Amount', 175], ['Description', 215]]);

    it('reads lines each with its own date as rows of their own, and keeps a short word', () => {
      const transactions = readLayoutTransactions([
        amountHeader,
        row(107, [['Jun', 40], ['03', 60], ['20.00', 170], ['ACH', 215], ['DEBIT', 235]]),
        row(107, [['Jun', 40], ['14', 60], ['84.99', 170], ['ACH', 215], ['DEBIT', 235]], 2),
        row(114, [['WEB', 215], ['ACME', 240], ['Cafe', 265]], 2),
        row(121, [['Jun', 40], ['17', 60], ['9.00', 175], ['Transfer', 215]], 2),
      ]);
      expect(transactions.map(({ dateText, amount, description }) => [dateText, amount, description])).toEqual([
        ['Jun 03', 20, 'ACH DEBIT'],
        ['Jun 14', 84.99, 'ACH DEBIT WEB ACME Cafe'],
        ['Jun 17', 9, 'Transfer'],
      ]);
    });

    it('reads a table printed in two blocks side by side, and stops at a balance summary', () => {
      const transactions = readLayoutTransactions([
        row(100, [
          ['Date', 40], ['Serial', 90], ['#', 130], ['Amount', 200],
          ['Date', 300], ['Serial', 350], ['#', 390], ['Amount', 460],
        ]),
        row(107, [
          ['Jun', 40], ['18', 60], ['4239', 90], ['2,000.00', 190],
          ['Jun', 300], ['26', 320], ['4244', 350], ['*', 385], ['2,274.00', 445],
        ]),
        row(114, [['Jun', 40], ['25', 60], ['4241', 90], ['10.00', 200]]),
        row(160, [['Date', 40], ['Balance', 150], ['Date', 300], ['Balance', 400]]),
        row(167, [['May', 40], ['31', 60], ['446.97', 150], ['Jun', 300], ['18', 320], ['24.00', 400]]),
      ]);
      expect(transactions.map(({ dateText, amount, description }) => [dateText, amount, description])).toEqual([
        ['Jun 18', 2000, '4239'],
        ['Jun 26', 2274, '4244 *'],
        ['Jun 25', 10, '4241'],
      ]);
    });
  });
});

describe('wrapped lines', () => {
  it('keeps a reference with a figure glued to its letters as text, not money', () => {
    const transactions = readLayoutTransactions([
      header,
      row(140, [['01/02/2025', 40], ['Cash', 110], ['10.00', 315]]),
      row(149, [['GA', 110], ['NR08484020', 125], ['BLZ100708480930.03/21.19UHR', 180]]),
      row(158, [['B-MEHRINGD', 110]]),
    ]);
    expect(transactions.map(t => t.description)).toEqual([
      'Cash GA NR08484020 BLZ100708480930.03/21.19UHR B-MEHRINGD',
    ]);
  });
});

describe('headings', () => {
  it('reads "Pay In" and "Pay Out" as money in and out, "Channel" as no text of the row', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 40],
        ['Channel', 120],
        ['Details', 180],
        ['Pay', 300],
        ['In', 318],
        ['Pay', 360],
        ['Out', 378],
        ['Balance', 440],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual([
      'date',
      'other',
      'description',
      'credit',
      'debit',
      'balance',
    ]);
  });

  it('reads the headings of a "Deposits/" over "Additions" header', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 40],
        ['Check Number', 70],
        ['Description', 140],
        ['Deposits/ Additions', 300],
        ['Withdrawals/ Subtractions', 380],
        ['Ending daily balance', 480],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual([
      'date',
      'other',
      'description',
      'credit',
      'debit',
      'balance',
    ]);
  });

  it('opens the text with the words after the date still under its heading', () => {
    const transactions = readLayoutTransactions([
      row(100, [
        ['Date', 16],
        ['Description', 209],
        ['Amount', 437],
        ['Balance', 499],
      ]),
      row(140, [
        ['04', 12],
        ['Jul', 21],
        ['POS', 38],
        ['Purchase', 53],
        ['ACME', 82],
        ['206.69', 453],
        ['3,193.31Cr', 511],
      ]),
    ]);
    expect(transactions.map(t => [t.description, t.balance])).toEqual([['POS Purchase ACME', 3193.31]]);
  });

  it('reads the balances of rows listed newest first from the oldest row', () => {
    const transactions = readLayoutTransactions([
      row(100, [['Date', 40], ['Description', 110], ['Amount', 400], ['Available', 485]]),
      row(140, [['08/16', 40], ['ACME', 110], ['-2.50', 400], ['4.10', 490]]),
      row(160, [['08/15', 40], ['ACME', 110], ['-773.50', 400], ['6.60', 490]]),
      row(180, [['08/15', 40], ['Deposit', 110], ['+800.00', 400], ['780.10', 490]]),
    ]);
    expect([openingBalanceFromRows(transactions), closingBalanceFromRows(transactions)]).toEqual([-19.9, 4.1]);
  });

  it('leaves "(Continued on next page)" out of the page\'s last row', () => {
    const transactions = readLayoutTransactions([
      header,
      row(140, [['01/02/2025', 40], ['ACME', 110], ['12.50', 315]]),
      row(149, [['(Continued', 110], ['on', 160], ['next', 175], ['page)', 195]]),
    ]);
    expect(transactions.map(t => t.description)).toEqual(['ACME']);
  });
});

describe('more headings', () => {
  it('reads "Payment (Debits)" as money out', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 40],
        ['Details', 110],
        ['Payment (Debits)', 250],
        ['Receipts (Credits)', 350],
        ['Balance', 470],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'debit', 'credit', 'balance']);
  });
});

describe('Indian headings', () => {
  it('reads Narration, Chq./Ref.No. and Value Dt', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 40],
        ['Narration', 150],
        ['Chq./Ref.No.', 290],
        ['Value Dt', 360],
        ['Withdrawal', 405],
        ['Amt.', 450],
        ['Deposit', 490],
        ['Amt.', 525],
        ['Closing', 560],
        ['Balance', 600],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual([
      'date',
      'description',
      'other',
      'otherDate',
      'debit',
      'credit',
      'balance',
    ]);
  });
});

describe('headings set apart', () => {
  it('reads "Deposits" and "Withdrawals" a column apart as two columns', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 40],
        ['Description', 140],
        ['Deposits', 325],
        ['Withdrawals', 381],
        ['Balance', 450],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'credit', 'debit', 'balance']);
  });
});

describe('underscore rules', () => {
  it('reads a heading set on an underscore rule ("_DATE")', () => {
    const columns = readHeaderRow(
      row(100, [
        ['_DATE', 40],
        ['DESCRIPTION', 90],
        ['WITHDRAWALS', 300],
        ['DEPOSITS', 380],
        ['BALANCE', 450],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'debit', 'credit', 'balance']);
  });
});

describe('Withdrawn', () => {
  it('reads "Withdrawn(£)" set close after "Paid In(£)" as money out', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 60],
        ['Description', 111],
        ['Paid', 358],
        ['In(£)', 377],
        ['Withdrawn(£)', 398],
        ['Balance(£)', 478],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'credit', 'debit', 'balance']);
  });
});

describe('a row is no header', () => {
  it('when it opens with a date or prints a sum, whatever its words', () => {
    const words: [string, number][] = [
      ['POS', 43],
      ['Debit', 62],
      ['-', 83],
      ['Debit', 88],
      ['Card', 109],
      ['1000', 129],
      ['Transaction', 149],
    ];
    expect(readHeaderRow(row(100, [['06-28', 14], ...words]))).toBeNull();
    expect(readHeaderRow(row(100, [...words, ['6.22', 455], ['-', 472], ['1,701.26', 559]]))).toBeNull();
  });
});

describe('Deposits and Withdrawals side by side', () => {
  it('are two columns however close, not the stacked heading of one', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 68],
        ['Description', 116],
        ['Deposits', 387],
        ['Withdrawals', 437],
        ['Balance', 506],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'credit', 'debit', 'balance']);
  });
});

describe('Romanian headings', () => {
  it('read "Data", "Descrierea tranzacției", "Sumă debit" and "Sumă credit"', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Data', 29],
        ['Descrierea', 160],
        ['tranzacției', 212],
        ['Sumă', 407],
        ['debit', 432],
        ['Sumă', 490],
        ['credit', 515],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'debit', 'credit']);
  });
});

describe('Transactions, withdrawn and deposited', () => {
  it('read as the text and the money out and in', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 73],
        ['Transactions', 113],
        ['withdrawn', 252],
        ['($)', 296],
        ['deposited', 322],
        ['($)', 361],
        ['Balance', 395],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'debit', 'credit', 'balance']);
  });
});

describe('funds out and funds in', () => {
  it('read as money out and in', () => {
    const columns = readHeaderRow(
      row(100, [
        ['date', 17],
        ['transaction', 82],
        ['funds', 356],
        ['out', 384],
        ['funds', 453],
        ['in', 481],
        ['balance', 543],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'debit', 'credit', 'balance']);
  });
});

describe('French headings', () => {
  it('read "Valeur" as the value date and "Nature de l’opération" as the text', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 43],
        ['Valeur', 89],
        ['Nature', 230],
        ['de', 262],
        ['l’opération', 275],
        ['Débit', 452],
        ['Crédit', 519],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'otherDate', 'description', 'debit', 'credit']);
  });
});

describe('an empty money cell', () => {
  it('printed "-" is no part of the row\'s text', () => {
    const transactions = readLayoutTransactions([
      row(100, [
        ['Date', 91],
        ['Description', 197],
        ['Withdrawal', 322],
        ['Deposit', 402],
        ['Balance', 475],
      ]),
      row(115, [['15/08/2022', 80], ['SALARY', 135], ['PAYMENT', 169], ['-', 375], ['1,119.00', 420], ['1,122.92', 493]]),
    ]);
    expect(transactions[0]).toMatchObject({ description: 'SALARY PAYMENT', credit: 1119 });
  });
});

describe('Italian headings', () => {
  it('read "Descrizione", "Uscite" and "Entrate"', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Data', 45],
        ['Valuta', 86],
        ['Descrizione', 128],
        ['Uscite', 470],
        ['Entrate', 530],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'otherDate', 'description', 'debit', 'credit']);
  });
});

describe('Tran Date alone', () => {
  it('dates the rows, Remarks is the text and Tran Id a column of its own', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Tran', 47],
        ['Id', 70],
        ['Tran', 130],
        ['Date', 155],
        ['Remarks', 270],
        ['Amount', 393],
        ['Balance', 485],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['other', 'date', 'description', 'amount', 'balance']);
  });
});

describe('Description of Transaction and Ref Number', () => {
  it('read as the text and a column of its own', () => {
    const columns = readHeaderRow(
      row(100, [
        ['Date', 7],
        ['Description', 43],
        ['of', 100],
        ['Transaction', 112],
        ['Ref', 396],
        ['Number', 414],
        ['Amount', 545],
      ]),
    );
    expect(columns?.map(column => column.role)).toEqual(['date', 'description', 'other', 'amount']);
  });
});
