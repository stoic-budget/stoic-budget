import {
  amountSide,
  sideFigure,
  compactDate,
  fileAmountReader,
  tabularAmount,
  threeDecimalMark,
  threeDecimalReading,
} from '@/modules/parsing/helpers/tabular-amount.helper';

describe('fileAmountReader', () => {
  it("reads a file's amounts by the decimal mark the file uses", () => {
    const comma = ['-25,00', '2.000,00', '-1 234,56', '(12,00)'];
    const read = fileAmountReader(comma);
    expect(comma.map(read)).toEqual([-25, 2000, -1234.56, -12]);
  });

  it('keeps a dot file as written, the comma its grouping', () => {
    const dot = ['-1,234.56', "1'234.50", '(12.00)', '1,000'];
    const read = fileAmountReader(dot);
    expect(dot.map(read)).toEqual([-1234.56, 1234.5, -12, 1000]);
  });

  it('reads a lone mark before three digits the way the rest of the file goes', () => {
    expect(fileAmountReader(['12,50', '1.500'])('1.500')).toBe(1500);
    expect(fileAmountReader(['12.50', '1,500'])('1,500')).toBe(1500);
    // The file's own decimal mark before three digits is a decimal, not grouping.
    const dot = fileAmountReader(['-12.345', '1.250']);
    expect(dot('-12.345')).toBe(-12.345);
    expect(dot('1.250')).toBe(1.25);
    expect(fileAmountReader(['-1,250', '-12,50'])('-1,250')).toBe(-1.25);
  });

  it('reads a figure that says its own mark on its own, whatever the file votes', () => {
    const comma = fileAmountReader(['-10,00', '-20,00', '-70,00']);
    expect(comma('-100.00')).toBe(-100);
    expect(comma('1,234.56')).toBe(1234.56);
    expect(fileAmountReader(['-1.00', '-2.00', '2.000,00'])('2.000,00')).toBe(2000);
  });

  it('reads nothing from an empty or unreadable value', () => {
    const read = fileAmountReader(['12.50']);
    expect(read(undefined)).toBeNull();
    expect(read('  ')).toBeNull();
    expect(read('n/a')).toBeNull();
  });
});

describe('tabularAmount', () => {
  it('reads the sign wherever the bank prints it', () => {
    expect(tabularAmount('$-12.00')).toBe(-12);
    expect(tabularAmount('USD -12.00')).toBe(-12);
    expect(tabularAmount('12.00 DR')).toBe(-12);
    expect(tabularAmount('12.00 CR')).toBe(12);
    expect(tabularAmount('1.500,00 (-)')).toBe(-1500);
    // DR/CR on figures without two decimals too.
    expect(tabularAmount('1200 DR')).toBe(-1200);
    expect(tabularAmount('12.5 dr')).toBe(-12.5);
    expect(tabularAmount('1,200 CR')).toBe(1200);
  });

  it('still reads plain figures and cell numbers', () => {
    expect(tabularAmount('12')).toBe(12);
    expect(tabularAmount('-7')).toBe(-7);
    expect(tabularAmount(42.5)).toBe(42.5);
    expect(tabularAmount('')).toBeNull();
    expect(tabularAmount(null)).toBeNull();
  });
});

describe('amountSide', () => {
  it('names the side of an unsigned amount', () => {
    expect(amountSide('Af')).toBe('debit');
    expect(amountSide('Bij')).toBe('credit');
    expect(amountSide(' DR. ')).toBe('debit');
    expect(amountSide('Credit')).toBe('credit');
    expect(amountSide('Betaalautomaat')).toBeNull();
    expect([amountSide('S'), amountSide('H')]).toEqual(['debit', 'credit']);
    expect([amountSide('Дебет'), amountSide('Кредит')]).toEqual(['debit', 'credit']);
    expect([amountSide('Cargo'), amountSide('Abono')]).toEqual(['debit', 'credit']);
  });
});

describe('compactDate', () => {
  it('reads year-first digit runs and refuses impossible days', () => {
    const date = compactDate('20260302');
    expect(date && [date.getFullYear(), date.getMonth() + 1, date.getDate()]).toEqual([2026, 3, 2]);
    expect(compactDate('20260230')).toBeNull();
    expect(compactDate('2026032')).toBeNull();
  });
});

describe('sideFigure', () => {
  it('takes the size of a debit or credit cell, whatever sign it carries', () => {
    expect(sideFigure('$-12.00')).toBe(12);
    expect(sideFigure('-12.00')).toBe(12);
    expect(sideFigure('12.00 DR')).toBe(12);
    expect(sideFigure('')).toBeUndefined();
    expect(sideFigure('0.00')).toBeUndefined();
  });
});

describe('tabularAmount in the row\'s currency (#1139)', () => {
  it('reads a KWD cell to the fils and keeps EUR, USD and JPY grouping', () => {
    expect(tabularAmount('-12.345', 'KWD')).toBe(-12.345);
    expect(tabularAmount('12.345 DR', 'BHD')).toBe(-12.345);
    expect(sideFigure('-0.125', 'OMR')).toBe(0.125);
    expect(sideFigure('7.250', 'KWD')).toBe(7.25);
    expect(tabularAmount('1.500', 'EUR')).toBe(1500);
    expect(tabularAmount('1,500', 'USD')).toBe(1500);
    expect(tabularAmount('1.500', 'JPY')).toBe(1500);
    expect(tabularAmount('-12.345')).toBe(-12345);
  });
});

describe('threeDecimalMark (#1139)', () => {
  it('finds the decimal comma a three-decimal file writes', () => {
    expect(threeDecimalMark(['-12,345', '1 234,567'])).toBe(',');
    expect(threeDecimalMark(['1.234,567', '12,345'])).toBe(',');
    expect(threeDecimalMark(['1234,567'])).toBe(',');
    expect(threeDecimalMark(['12,5', '7,250'])).toBe(',');
  });

  it('keeps the dot when the file says nothing else, as Gulf banks write', () => {
    expect(threeDecimalMark(['1,500', '-12.345'])).toBe('.');
    expect(threeDecimalMark(['2,000.250', '12,345'])).toBe('.');
    expect(threeDecimalMark(['1,234,567'])).toBe('.');
    expect(threeDecimalMark([])).toBe('.');
  });

  it('lets no figure with one or two decimals flip a file its other figures read with a dot', () => {
    expect(threeDecimalMark(['-12.345', '0,50', '0,50'])).toBe('.');
    expect(threeDecimalMark(['12,345', '0,5'])).toBe(',');
    // A figure that shows both marks or space grouping still decides.
    expect(threeDecimalMark(['-12.345', '1 234,567', '0,50'])).toBe(',');
  });

  it('reads a cell by the mark it is given', () => {
    expect(tabularAmount('1 234,567', 'TND', ',')).toBe(1234.567);
    expect(tabularAmount('-12,345', 'TND', ',')).toBe(-12.345);
    expect(tabularAmount('1,500', 'KWD', '.')).toBe(1500);
    // A two-decimal currency is read as before, whatever the mark.
    expect(tabularAmount('1,500', 'EUR', ',')).toBe(1500);
  });
});

describe('threeDecimalReading (#1139)', () => {
  it('is sure when a figure says the mark, and gives the dot as a guess when none does', () => {
    expect(threeDecimalReading(['-12,345', '1 234,567'])).toMatchObject({ mark: ',', sure: true });
    expect(threeDecimalReading(['1.234,567', '12,345'])).toMatchObject({ mark: ',', sure: true });
    expect(threeDecimalReading(['1,234,567', '12,345'])).toMatchObject({ mark: '.', sure: true });
    expect(threeDecimalReading(['1234.567'])).toMatchObject({ mark: '.', sure: true });
    expect(threeDecimalReading(['12,345', '1,500'])).toEqual({
      mark: '.',
      sure: false,
      example: '12,345',
    });
  });

  it('is sure when hints agree and no figure reads the other mark before three digits', () => {
    // A thousands comma is not followed by two digits: "," is the decimal mark.
    expect(threeDecimalReading(['-12,345', '0,50'])).toEqual({ mark: ',', sure: true, example: '12,345' });
    expect(threeDecimalReading(['12,345', '1,500', '-0,5'])).toMatchObject({ mark: ',', sure: true });
    // A figure reading the other mark before three digits contradicts the hint: still asked.
    expect(threeDecimalReading(['-12.345', '0,50'])).toMatchObject({ mark: '.', sure: false });
    // Hints of both marks agree with nothing.
    expect(threeDecimalReading(['0,50', '0.5'])).toMatchObject({ sure: false });
    // All ambiguous: asked.
    expect(threeDecimalReading(['12,345', '1,500'])).toMatchObject({ sure: false });
  });

  it('names a figure with a whole part first, one without only when there is no other', () => {
    expect(threeDecimalReading(['-,500', '1,500']).example).toBe('1,500');
    expect(threeDecimalReading(['-,500']).example).toBe(',500');
  });

  it('names only a figure of the rows asked about', () => {
    expect(threeDecimalReading(['1,500', '0,250'], ['0,250']).example).toBe('0,250');
    expect(threeDecimalReading(['1,500', '0,250'], []).example).toBeUndefined();
  });

  it('names the first figure with one mark before three digits, and none when there is none', () => {
    expect(threeDecimalReading(['5', '-7,25', '1.500', '2,000']).example).toBe('1.500');
    expect(threeDecimalReading(['5', '-7.25']).example).toBeUndefined();
    expect(threeDecimalReading([])).toEqual({ mark: '.', sure: false, example: undefined });
  });
});
