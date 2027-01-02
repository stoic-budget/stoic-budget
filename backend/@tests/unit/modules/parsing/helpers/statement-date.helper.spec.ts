import {
  detectNumericDateOrder,
  findFullDates,
  oneMonthBefore,
  openDateOrder,
  orderWithinPeriod,
  parseDateParts,
  resolveDate,
} from '@/modules/parsing/helpers/statement-date.helper';

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

describe('statement-date.helper', () => {
  it.each([
    ['17/01/2025', 'dmy', { day: 17, month: 1, year: 2025 }],
    ['09/13', 'mdy', { day: 13, month: 9, year: undefined }],
    ['01.05', 'dmy', { day: 1, month: 5, year: undefined }],
    ['2025-05-31', 'dmy', { day: 31, month: 5, year: 2025 }],
    ['2020/09/30', 'mdy', { day: 30, month: 9, year: 2020 }],
    ['2020.10.05', 'dmy', { day: 5, month: 10, year: 2020 }],
    ['1 mei', 'dmy', { day: 1, month: 5, year: undefined }],
    ['02 janv. 25', 'dmy', { day: 2, month: 1, year: 2025 }],
    ['31 janvier 2025', 'dmy', { day: 31, month: 1, year: 2025 }],
    ['02-Mar-2025', 'dmy', { day: 2, month: 3, year: 2025 }],
    ['02Jul24', 'dmy', { day: 2, month: 7, year: 2024 }],
    ['1er février 2025', 'dmy', { day: 1, month: 2, year: 2025 }],
    ['3 März', 'dmy', { day: 3, month: 3, year: undefined }],
    ['3. März 2026', 'dmy', { day: 3, month: 3, year: 2026 }],
    ['3. Mai', 'dmy', { day: 3, month: 5, year: undefined }],
    ['5 de mayo de 2026', 'dmy', { day: 5, month: 5, year: 2026 }],
    ['5 de mayo', 'dmy', { day: 5, month: 5, year: undefined }],
    ['1 de enero del 2026', 'dmy', { day: 1, month: 1, year: 2026 }],
    ['Sep 3, 2025', 'dmy', { day: 3, month: 9, year: 2025 }],
    ['September 7,2017', 'dmy', { day: 7, month: 9, year: 2017 }],
    ['14 dic', 'dmy', { day: 14, month: 12, year: undefined }],
    ['JAN01', 'dmy', { day: 1, month: 1, year: undefined }],
  ] as const)('reads %s', (text, order, expected) => {
    expect(parseDateParts(text, order)).toEqual(expected);
  });

  it.each([
    '8373579',
    '13/13',
    '1 Sep Faster',
    'Paynow',
    '38.2gal',
    '1.450,77',
    'Jun 18 4239',
    '16 de Septiembre 2010',
    '5 de mar',
    '5 de mei',
    'Nr. 5 de 2026',
    '3. Rate 2026',
  ])(
    'does not read %s as a date',
    text => {
      expect(parseDateParts(text, 'dmy')).toBeNull();
    },
  );

  it.each([
    ['Kontoauszug vom 1. März 2026 bis 31. März 2026', ['2026-03-01', '2026-03-31']],
    ['Extracto del 1 de mayo de 2026 al 31 de mayo de 2026', ['2026-05-01', '2026-05-31']],
    ['Extracto del 1 de enero del 2026 al 31 de enero del 2026', ['2026-01-01', '2026-01-31']],
    ['Kontoauszug 1.März 2026 bis 31.März 2026', ['2026-03-01', '2026-03-31']],
    ['ACME AV 16 DE SEPTIEMBRE 2010 CDMX', []],
  ])('finds the German and Spanish full dates in %s', (text, days) => {
    expect(findFullDates(text, 'dmy').map(found => iso(found.date))).toEqual(days);
  });

  it('settles day/month order from a component that can only be a day', () => {
    expect(detectNumericDateOrder(['01/01/2025', '17/01/2025'])).toBe('dmy');
    expect(detectNumericDateOrder(['09/01', '09/13'])).toBe('mdy');
    expect(detectNumericDateOrder(['01/02', '03/04'])).toBeNull();
    // Month and day of a year-first date do not decide.
    expect(detectNumericDateOrder(['2020/09/30', '2020/10/31'])).toBeNull();
    // Dashes too: "12-31" is month-first, and an ISO date decides nothing.
    expect(detectNumericDateOrder(['12-20', '12-31'])).toBe('mdy');
    expect(detectNumericDateOrder(['2020-09-30', '2020-10-31'])).toBeNull();
  });

  it('settles an open day/month order by the period printed in words', () => {
    const period = { from: new Date(2022, 6, 9), to: new Date(2022, 7, 8) };
    expect(orderWithinPeriod(['07/09', '08/04', '08/05'], period)).toBe('mdy');
    expect(orderWithinPeriod(['09/07', '04/08'], period)).toBe('dmy');
    expect(orderWithinPeriod(['01/02'], period)).toBeNull();
    expect(orderWithinPeriod(['07/09'], null)).toBeNull();
  });

  it('gives a yearless date the statement year, or the year before across a new year', () => {
    const closedInJanuary = new Date(2026, 0, 10);
    expect(iso(resolveDate({ day: 28, month: 12 }, closedInJanuary))).toBe('2025-12-28');
    expect(iso(resolveDate({ day: 5, month: 1 }, closedInJanuary))).toBe('2026-01-05');
    expect(iso(resolveDate({ day: 5, month: 1, year: 2024 }, closedInJanuary))).toBe('2024-01-05');
  });

  it('finds dates with a year in free text, in order', () => {
    const text = 'Période du 1 janvier 2025 au 31.01.2025, émis le 2025-02-03';
    expect(findFullDates(text, 'dmy').map(found => iso(found.date))).toEqual([
      '2025-01-01',
      '2025-01-31',
      '2025-02-03',
    ]);
    expect(findFullDates('Statement Date 2020/10/31', 'mdy').map(found => iso(found.date))).toEqual([
      '2020-10-31',
    ]);
    // Glued: "31AUG23 OPENING BALANCE", but no reference such as "12ABC34".
    expect(
      findFullDates('31AUG23 OPENING BALANCE 02Jul2024 ref 12ABC34', 'dmy').map(found => iso(found.date)),
    ).toEqual(['2023-08-31', '2024-07-02']);
  });

  it('finds a day-month-year date joined by hyphens', () => {
    expect(
      findFullDates('From 02-Mar-2025 to 01-Apr-2025', 'dmy').map(found => iso(found.date)),
    ).toEqual(['2025-03-02', '2025-04-01']);
  });
});

describe('a full stop after the year', () => {
  it('reads "18 May 23." as the date', () => {
    expect(parseDateParts('18 May 23.', 'dmy')).toMatchObject({ year: 2023, month: 5, day: 18 });
  });
});

describe('a day written with its ordinal', () => {
  it('reads "12th Apr", "1st May", "2nd May" and "23rd Apr 2024"', () => {
    expect(parseDateParts('12th Apr', 'dmy')).toMatchObject({ day: 12, month: 4 });
    expect(parseDateParts('1st May', 'dmy')).toMatchObject({ day: 1, month: 5 });
    expect(parseDateParts('2nd May', 'dmy')).toMatchObject({ day: 2, month: 5 });
    expect(parseDateParts('23rd Apr 2024', 'dmy')).toMatchObject({ day: 23, month: 4, year: 2024 });
  });
});

describe('a month, a day and a two-digit year', () => {
  it('reads "JUL 31/24"', () => {
    expect(parseDateParts('jul 31/24', 'dmy')).toMatchObject({ day: 31, month: 7, year: 2024 });
  });
});

describe('openDateOrder', () => {
  it('reads a dot day first; only another dotted date on a US document turns it, and still as a guess', () => {
    expect(openDateOrder('.')).toEqual({ order: 'dmy', guessed: false });
    expect(openDateOrder('.', { settled: 'dmy', monthFirst: true })).toEqual({ order: 'dmy', guessed: false });
    expect(openDateOrder('.', { settled: 'mdy', monthFirst: true })).toEqual({ order: 'mdy', guessed: true });
  });

  it('keeps a dot day first but calls it a guess when a US hint or a dotted date disagrees', () => {
    expect(openDateOrder('.', { monthFirst: true })).toEqual({ order: 'dmy', guessed: true });
    expect(openDateOrder('.', { settled: 'mdy' })).toEqual({ order: 'dmy', guessed: true });
  });

  it('lets other dates settle a slash or a dash, else follows the hint as a guess', () => {
    expect(openDateOrder('/', { settled: 'dmy', monthFirst: true })).toEqual({ order: 'dmy', guessed: false });
    expect(openDateOrder('/', { monthFirst: true })).toEqual({ order: 'mdy', guessed: true });
    expect(openDateOrder('-')).toEqual({ order: 'dmy', guessed: true });
  });
});

describe('oneMonthBefore', () => {
  it.each([
    ['2026-03-31', '2026-02-28'],
    ['2028-03-31', '2028-02-29'],
    ['2026-05-31', '2026-04-30'],
    ['2026-01-31', '2025-12-31'],
    ['2026-03-15', '2026-02-15'],
  ])('puts %s one month earlier on %s, held to the month end (#2166)', (day, expected) => {
    const [year, month, date] = day.split('-').map(Number);
    expect(iso(oneMonthBefore(new Date(year, month - 1, date)))).toBe(expected);
  });

  it('keeps the time of day', () => {
    const before = oneMonthBefore(new Date(2026, 2, 31, 14, 30));
    expect([iso(before), before.getHours(), before.getMinutes()]).toEqual(['2026-02-28', 14, 30]);
  });
});
