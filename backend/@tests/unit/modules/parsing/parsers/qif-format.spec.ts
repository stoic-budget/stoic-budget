import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { QifParser } from '@/modules/parsing/parsers/qif.parser';
import { parseQif } from '@/modules/parsing/parsers/qif-format.util';
import { readQifCategory } from '@/modules/parsing/parsers/qif-splits.util';

const qif = (...lines: string[]) => lines.join('\n');

describe('QIF categories (L)', () => {
  it('reads a category and its levels, without the class', () => {
    expect(readQifCategory('Food:Groceries')).toEqual({ categoryName: 'Food:Groceries' });
    expect(readQifCategory(' Food : Groceries /Holiday')).toEqual({ categoryName: 'Food:Groceries' });
  });

  it('reads [Account] as a transfer, not a category', () => {
    expect(readQifCategory('[Rainy Day Savings]')).toEqual({ transferAccount: 'Rainy Day Savings' });
    expect(readQifCategory('[Rainy Day Savings]/Holiday')).toEqual({
      transferAccount: 'Rainy Day Savings',
    });
  });

  it('reads nothing from an empty value or the split placeholder', () => {
    expect(readQifCategory(undefined)).toEqual({});
    expect(readQifCategory('--Split--')).toEqual({});
    expect(readQifCategory('[]')).toEqual({});
  });

  it('puts the category and the transfer on the parsed rows', () => {
    const parsed = parseQif(
      qif(
        '!Type:Bank',
        'D09/03/2026',
        'T-42.50',
        'PACME Store',
        'LShopping:Gadgets',
        '^',
        'D09/04/2026',
        'T-100.00',
        'PTransfer',
        'L[Rainy Day Savings]',
        '^',
      ),
    );
    expect(parsed.transactions[0]).toMatchObject({ debit: 42.5, categoryName: 'Shopping:Gadgets' });
    expect(parsed.transactions[0].transferAccount).toBeUndefined();
    expect(parsed.transactions[1]).toMatchObject({
      debit: 100,
      transferAccount: 'Rainy Day Savings',
    });
    expect(parsed.transactions[1].categoryName).toBeUndefined();
  });
});

describe('QIF splits (S/E/$)', () => {
  const split = (total: string, ...parts: string[]) =>
    parseQif(qif('!Type:Bank', 'D09/05/2026', `T${total}`, 'PExample Grocer', ...parts, '^'));

  it('makes each split line a part with its own category, memo and amount', () => {
    const parsed = split(
      '-100.00',
      'L--Split--',
      'SFood:Groceries',
      'EWeekly shop',
      '$-60.00',
      'SHousehold',
      '$-40.00',
    );
    const [row] = parsed.transactions;
    expect(row).toMatchObject({ debit: 100 });
    expect(row.categoryName).toBeUndefined();
    expect(row.splits).toEqual([
      { amount: 60, categoryName: 'Food:Groceries', memo: 'Weekly shop' },
      { amount: 40, categoryName: 'Household' },
    ]);
    expect(parsed.warnings).toBeUndefined();
  });

  it('keeps parts that fall short of the row, with the rest as a part without a category', () => {
    const parsed = split('-100.00', 'SFood', '$-60.00', 'SHousehold', '$-25.00');
    expect(parsed.transactions[0].splits).toEqual([
      { amount: 60, categoryName: 'Food' },
      { amount: 25, categoryName: 'Household' },
      { amount: 15 },
    ]);
    expect(parsed.warnings).toEqual([
      'Row 1 (2026-09-05): its split parts add up to 85.00 of 100.00; the remaining 15.00 is kept as a part without a category',
    ]);
  });

  it('keeps a row whole when its parts add up to more than it', () => {
    const parsed = split('-100.00', 'SFood', '$-80.00', 'SHousehold', '$-40.00');
    expect(parsed.transactions[0].splits).toBeUndefined();
    expect(parsed.transactions[0].debit).toBe(100);
    expect(parsed.warnings?.[0]).toContain('more than the row');
  });

  it('keeps a row whole when its parts go both in and out', () => {
    const parsed = split('800.00', 'SSalary', '$1000.00', 'STaxes', '$-200.00');
    expect(parsed.transactions[0].splits).toBeUndefined();
    expect(parsed.transactions[0].credit).toBe(800);
    expect(parsed.warnings?.[0]).toContain('both in and out');
  });

  it('takes a lone part as the row category instead of a split', () => {
    const parsed = split('-30.00', 'SFood:Dining', '$-30.00');
    expect(parsed.transactions[0].splits).toBeUndefined();
    expect(parsed.transactions[0].categoryName).toBe('Food:Dining');
  });

  it('reads unsigned parts the way the row goes', () => {
    const parsed = split('-100.00', 'SFood', '$60.00', 'SHousehold', '$40.00');
    expect(parsed.transactions[0]).toMatchObject({ debit: 100 });
    expect(parsed.transactions[0].splits).toEqual([
      { amount: 60, categoryName: 'Food' },
      { amount: 40, categoryName: 'Household' },
    ]);
    expect(parsed.warnings).toBeUndefined();
  });

  it('says the parts add up to more, not that they go both ways, when they all go one way', () => {
    const parsed = split('-100.00', 'SFood', '$80.00', 'SHousehold', '$40.00');
    expect(parsed.transactions[0].splits).toBeUndefined();
    expect(parsed.warnings).toEqual([
      "Row 1 (2026-09-05): its split parts add up to 120.00, more than the row's 100.00; the row is kept whole",
    ]);
  });

  it('cuts a part sent to another account out into a row of its own, the rest a row of the reduced amount', () => {
    const parsed = split(
      '-100.00',
      'L--Split--',
      'SZeta Market',
      '$-60.00',
      'S[Rainy Day Savings]',
      'EPut aside',
      '$-40.00',
    );
    expect(parsed.transactions).toEqual([
      expect.objectContaining({
        debit: 40,
        counterpartyName: 'Example Grocer',
        paymentPurpose: 'Put aside',
        transferAccount: 'Rainy Day Savings',
      }),
      expect.objectContaining({ debit: 60, counterpartyName: 'Example Grocer', categoryName: 'Zeta Market' }),
    ]);
    expect(parsed.transactions.every(row => row.splits === undefined)).toBe(true);
    expect(parsed.transactions[1].transferAccount).toBeUndefined();
    expect(parsed.warnings).toBeUndefined();
  });

  it('keeps the other parts a split of what is left, to the cent', () => {
    const parsed = split(
      '-100.01',
      'SFood',
      '$-33.34',
      'S[Rainy Day Savings]',
      '$-33.33',
      'SHousehold',
      '$-33.34',
    );
    const [transfer, rest] = parsed.transactions;
    expect(transfer).toMatchObject({ debit: 33.33, transferAccount: 'Rainy Day Savings' });
    expect(rest.debit).toBe(66.68);
    expect(rest.splits).toEqual([
      { amount: 33.34, categoryName: 'Food' },
      { amount: 33.34, categoryName: 'Household' },
    ]);
  });

  it('turns a split made only of transfers into transfer rows', () => {
    const parsed = split('-50.00', 'S[Rainy Day Savings]', '$-20.00', 'S[Holiday Fund]', '$-30.00');
    expect(parsed.transactions).toEqual([
      expect.objectContaining({ debit: 20, transferAccount: 'Rainy Day Savings' }),
      expect.objectContaining({ debit: 30, transferAccount: 'Holiday Fund' }),
    ]);
  });

  it('gives each cut-out part its own fingerprint name, the same on every read', () => {
    const file = qif(
      '!Type:Bank',
      'D09/05/2026',
      'T1000.00',
      'PEmployer One',
      'SSalary',
      '$900.00',
      'S[Rainy Day Savings]',
      '$100.00',
      '^',
      'D09/05/2026',
      'T500.00',
      'PEmployer Two',
      'SSalary',
      '$400.00',
      'S[Rainy Day Savings]',
      '$100.00',
      '^',
      'D09/05/2026',
      'T-250.00',
      'PZeta Market',
      'SFood',
      '$-50.00',
      'S[Rainy Day Savings]',
      '$-100.00',
      'S[Rainy Day Savings]',
      '$-100.00',
      '^',
    );
    const cut = (text: string) =>
      parseQif(text).transactions.filter(row => row.transferAccount === 'Rainy Day Savings');
    const names = cut(file).map(row => row.fingerprintMerchant);
    expect(cut(file).map(row => row.counterpartyName)).toEqual([
      'Employer One',
      'Employer Two',
      'Zeta Market',
      'Zeta Market',
    ]);
    expect(new Set(names).size).toBe(4);
    expect(names.every(name => name && name.length <= 50)).toBe(true);
    expect(cut(file).map(row => row.fingerprintMerchant)).toEqual(names);
    const rest = parseQif(file).transactions.filter(row => !row.transferAccount);
    expect(rest).toHaveLength(3);
    expect(rest.every(row => row.fingerprintMerchant === undefined)).toBe(true);
  });

  it('keys whole transfer rows too, so equal ones of one day are not repeats; plain rows get no key', () => {
    const row = (category: string) => ['D10/12/2026', 'T100.00', 'PZeta Market', `L${category}`, '^'];
    const parsed = parseQif(
      qif('!Type:Bank', ...row('[Pay Checking]'), ...row('[Pay Checking]'), ...row('Refunds'), ...row('Refunds')),
    );
    const [first, second, ...plain] = parsed.transactions;
    expect([first, second].map(item => item.transferAccount)).toEqual(['Pay Checking', 'Pay Checking']);
    expect(first.fingerprintMerchant).toBeTruthy();
    expect(second.fingerprintMerchant).toBeTruthy();
    expect(second.fingerprintMerchant).not.toBe(first.fingerprintMerchant);
    expect(parseQif(qif('!Type:Bank', ...row('[Pay Checking]'))).transactions[0].fingerprintMerchant).toBe(
      first.fingerprintMerchant,
    );
    expect(plain.map(item => item.fingerprintMerchant)).toEqual([undefined, undefined]);
  });

  it('says what is left after a transfer that goes the other way, as the rows show it', () => {
    const parsed = split('-100.00', 'SFood', '$-50.00', 'S[Rainy Day Savings]', '$20.00');
    expect(parsed.transactions).toEqual([
      expect.objectContaining({ credit: 20, transferAccount: 'Rainy Day Savings' }),
      expect.objectContaining({ debit: 120, splits: [{ amount: 50, categoryName: 'Food' }, { amount: 70 }] }),
    ]);
    expect(parsed.warnings).toEqual([
      'Row 1 (2026-09-05): its split parts add up to 50.00 of the 120.00 left after its transfers; the remaining 70.00 is kept as a part without a category',
    ]);
  });

  it('cuts out a transfer that goes the other way and keeps the rest', () => {
    const parsed = split('-100.00', 'SFood', '$-140.00', 'S[Rainy Day Savings]', '$40.00');
    expect(parsed.transactions).toEqual([
      expect.objectContaining({ credit: 40, transferAccount: 'Rainy Day Savings' }),
      expect.objectContaining({ debit: 140, categoryName: 'Food' }),
    ]);
    expect(parsed.warnings).toBeUndefined();
  });

  it('makes the part a transfer leaves short a part without a category', () => {
    const parsed = split('-50.00', 'S[Rainy Day Savings]', '$-20.00', 'ETip jar', '$-30.00');
    expect(parsed.transactions).toEqual([
      expect.objectContaining({ debit: 20, transferAccount: 'Rainy Day Savings' }),
      expect.objectContaining({ debit: 30 }),
    ]);
    expect(parsed.transactions[1].categoryName).toBeUndefined();
    expect(parsed.transactions[1].transferAccount).toBeUndefined();
  });
});

describe('QIF accounts (!Account)', () => {
  const file = qif(
    '!Option:AutoSwitch',
    '!Account',
    'NEveryday Account',
    'TBank',
    '^',
    'NRainy Day Savings',
    'TBank',
    '^',
    '!Clear:AutoSwitch',
    '!Account',
    'NEveryday Account',
    'TBank',
    '^',
    '!Type:Bank',
    'D09/01/2026',
    'T500.00',
    'POpening Balance',
    'L[Everyday Account]',
    '^',
    'D09/02/2026',
    'T-200.00',
    'PTransfer',
    'L[Rainy Day Savings]',
    '^',
    '!Account',
    'NRainy Day Savings',
    'TBank',
    '^',
    '!Type:Bank',
    'D09/02/2026',
    'T200.00',
    'PTransfer',
    'L[Everyday Account]',
    '^',
  );

  it('makes each account with rows a statement of its own, named as in the file', () => {
    const parsed = parseQif(file);
    expect(parsed.metadata.accountNumber).toBe('Everyday Account');
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0]).toMatchObject({ debit: 200, transferAccount: 'Rainy Day Savings' });
    expect(parsed.otherAccounts).toHaveLength(1);
    expect(parsed.otherAccounts?.[0].metadata.accountNumber).toBe('Rainy Day Savings');
    expect(parsed.otherAccounts?.[0].transactions).toEqual([
      expect.objectContaining({ credit: 200, transferAccount: 'Everyday Account' }),
    ]);
  });

  it("reads an account's opening transfer to itself as its opening balance, not a row", () => {
    const parsed = parseQif(file);
    expect(parsed.metadata.balanceStart).toBe(500);
    expect(parsed.transactions.some(row => row.counterpartyName === 'Opening Balance')).toBe(false);
  });

  it('reads the opening balance of a file without !Account', () => {
    const parsed = parseQif(
      qif(
        '!Type:Bank',
        'D09/01/2026',
        'T1000.00',
        'POpening Balance',
        'L[Everyday Account]',
        '^',
        'D09/03/2026',
        'T-9.99',
        'PACME Store',
        '^',
      ),
    );
    // Not named after the opening row: an export without it must be the same account.
    expect(parsed.metadata).toMatchObject({ balanceStart: 1000, accountNumber: 'Unknown' });
    expect(parsed.transactions).toEqual([expect.objectContaining({ debit: 9.99 })]);
  });

  it('keeps a file without !Account as one statement of an unknown account', () => {
    const parsed = parseQif(qif('!Type:CCard', 'D09/03/2026', 'T-9.99', 'PACME Store', '^'));
    expect(parsed.metadata.accountNumber).toBe('Unknown');
    expect(parsed.otherAccounts).toBeUndefined();
    expect(parsed.transactions).toHaveLength(1);
  });
});

describe('QIF sections that are not transactions', () => {
  it('reads past category, class and memorized lists and options', () => {
    const parsed = parseQif(
      qif(
        '!Option:MDY',
        '!Type:Cat',
        'NFood',
        'E',
        '^',
        '!Type:Class',
        'NHoliday',
        '^',
        '!Type:Memorized',
        'KC',
        'T-12.00',
        'PACME Store',
        '^',
        '!Type:Bank',
        'D09/06/2026',
        'T-5.00',
        'PExample Cafe',
        '^',
      ),
    );
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0]).toMatchObject({ debit: 5, counterpartyName: 'Example Cafe' });
    expect(parsed.warnings).toBeUndefined();
  });

  it('skips investment records and says so', () => {
    const parsed = parseQif(
      qif(
        '!Account',
        'NBrokerage',
        'TInvst',
        '^',
        '!Type:Invst',
        'D09/07/2026',
        'NBuy',
        'YExample Index Fund',
        'I10.00',
        'Q3',
        'T30.00',
        '^',
        '!Account',
        'NEveryday Account',
        'TBank',
        '^',
        '!Type:Bank',
        'D09/07/2026',
        'T-30.00',
        'PExample Broker',
        '^',
      ),
    );
    expect(parsed.metadata.accountNumber).toBe('Everyday Account');
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.otherAccounts).toBeUndefined();
    expect(parsed.warnings).toEqual([
      '1 investment records (!Type:Invst) were skipped: investment accounts are not imported from QIF',
    ]);
  });

  it('reads a file that starts with a byte-order mark', () => {
    const parsed = parseQif(`﻿${qif('!Type:Bank', 'D09/08/2026', 'T-1.00', 'PACME Store', '^')}`);
    expect(parsed.transactions).toHaveLength(1);
  });
});

describe('QIF dates', () => {
  const days = (...dates: string[]) =>
    parseQif(qif('!Type:Bank', ...dates.flatMap(date => [`D${date}`, 'T-10.00', 'PACME Store', '^'])))
      .transactions.map(row => row.transactionDate.toISOString().slice(0, 10));

  it('reads dates written with dots day-first, even when every day is 12 or less (#1939)', () => {
    expect(days('01.02.2026', '05.02.2026')).toEqual(['2026-02-01', '2026-02-05']);
  });

  it('still reads slashed dates that read both ways month-first, as Quicken in the US writes them', () => {
    expect(days('01/02/2026', "1/ 5'26")).toEqual(['2026-01-02', '2026-01-05']);
  });

  it('reads dotted dates month-first when only that order fits every date (#1939)', () => {
    expect(days('02.13.2026', '02.01.2026')).toEqual(['2026-02-13', '2026-02-01']);
  });

  it('keeps month-first for a file that mixes dotted and slashed dates (#1939)', () => {
    expect(days('01.02.2026', '01/03/2026')).toEqual(['2026-01-02', '2026-01-03']);
  });
});

describe('QIF amounts', () => {
  const amounts = (...values: string[]) =>
    parseQif(
      qif('!Type:Bank', ...values.flatMap((value, i) => [`D09/1${i}/2026`, value, 'PACME Store', '^'])),
    ).transactions.map(row => (row.debit ? -row.debit : row.credit));

  it('reads amounts written with a decimal comma (#1135)', () => {
    expect(amounts('T-25,00', 'T2.000,00', 'T-1 234,56')).toEqual([-25, 2000, -1234.56]);
  });

  it('reads grouping apostrophes and parentheses for money out', () => {
    expect(amounts("T1'234.50", 'T(12.00)', 'T-1,234.56')).toEqual([1234.5, -12, -1234.56]);
  });

  it('reads split parts with the same decimal mark as the rows', () => {
    const parsed = parseQif(
      qif('!Type:Bank', 'D09/05/2026', 'T-100,00', 'PExample Grocer', 'SFood', '$-60,00', 'SHousehold', '$-40,00', '^'),
    );
    expect(parsed.transactions[0].debit).toBe(100);
    expect(parsed.transactions[0].splits?.map(part => part.amount)).toEqual([60, 40]);
    expect(parsed.warnings).toBeUndefined();
  });

  it('reads three decimals in a file written with the dot, and the comma beside a comma file', () => {
    expect(amounts('T-12.345', 'T1.250')).toEqual([-12.345, 1.25]);
    expect(amounts('T-1,250', 'T-12,50')).toEqual([-1.25, -12.5]);
  });

  it('reads a row that says its own mark on its own, whatever the file votes', () => {
    expect(amounts('T-1.00', 'T-2.00', 'T2.000,00')).toEqual([-1, -2, 2000]);
    const parsed = parseQif(
      qif('!Type:Bank', 'D09/05/2026', 'T-100.00', 'PExample Grocer', 'SFood', '$-10,00', 'SHome', '$-20,00', 'SFun', '$-70,00', '^'),
    );
    expect(parsed.transactions[0].debit).toBe(100);
    expect(parsed.transactions[0].splits?.map(part => part.amount)).toEqual([10, 20, 70]);
    expect(parsed.warnings).toBeUndefined();
  });

  it('lets the split parts decide the mark of a row that leaves it open', () => {
    const parsed = parseQif(
      qif('!Type:Bank', 'D09/05/2026', 'T-1.250', 'PExample Grocer', 'SFood', '$-1.000,00', 'SHome', '$-250,00', '^'),
    );
    expect(parsed.transactions[0].debit).toBe(1250);
    expect(parsed.transactions[0].splits?.map(part => part.amount)).toEqual([1000, 250]);
  });

  it('reads past a record without an amount, as nothing lost', () => {
    const parsed = parseQif(qif('!Type:Bank', 'D09/06/2026', 'PACME Store', '^', 'D09/07/2026', 'T', 'PACME Store', '^'));
    expect(parsed.transactions).toHaveLength(0);
  });

  it('passes a row whose amount it cannot read on as unreadable, so it counts as lost', () => {
    for (const written of ['T-', 'T(abc)', 'Tunknown']) {
      const row = parseQif(qif('!Type:Bank', 'D09/06/2026', written, 'PACME Store', '^')).transactions;
      expect(row).toHaveLength(1);
      expect(row[0].debit).toBeNaN();
    }
    const parsed = parseQif(qif('!Type:Bank', 'D09/06/2026', 'Tunknown', 'PACME Store', '^'));
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0].counterpartyName).toBe('ACME Store');
    expect(parsed.transactions[0].debit).toBeNaN();
    expect(parsed.transactions[0].credit).toBeUndefined();
  });
});

describe('QifParser', () => {
  it('reads a Windows-1251 file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qif-'));
    const file = path.join(dir, 'export.qif');
    const payee = 'Магазин Пример';
    const text = qif('!Type:Bank', 'D09/09/2026', 'T-15.00', `P${payee}`, 'LПродукты', '^');
    // Windows-1251 by hand: А..я are 0xC0..0xFF, ASCII stays as it is.
    const bytes = Buffer.from(
      [...text].map(char => {
        const code = char.charCodeAt(0);
        return code >= 0x410 && code <= 0x44f ? code - 0x410 + 0xc0 : code;
      }),
    );
    fs.writeFileSync(file, bytes);
    try {
      const parsed = await new QifParser().parse(file);
      expect(parsed.transactions[0]).toMatchObject({ counterpartyName: payee, categoryName: 'Продукты' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
