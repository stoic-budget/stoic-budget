import {
  amountSide,
  sideFigure,
  compactDate,
  fileAmountReader,
  tabularAmount,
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
