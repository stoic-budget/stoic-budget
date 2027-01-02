import {
  FormulaError,
  assertValidFormula,
  collectFieldRefs,
  evaluateFormula,
  evaluateFormulaDetailed,
  inferFormulaResultType,
  tokenizeFormula,
} from '../../../src/modules/custom-tables/helpers/formula-evaluator';

describe('evaluateFormula', () => {
  const row = { amount: '1000', rate: '0.2', qty: 3, paid: true, note: 'текст' };

  it('respects operator precedence', () => {
    expect(evaluateFormula('[amount] + [qty] * 2', row)).toBe(1006);
  });

  it('respects parentheses', () => {
    expect(evaluateFormula('([amount] + [qty]) * 2', row)).toBe(2006);
  });

  it('computes a VAT-style expression', () => {
    expect(evaluateFormula('[amount] * [rate]', row)).toBeCloseTo(200);
  });

  it('treats an empty cell as zero rather than failing the whole column', () => {
    expect(evaluateFormula('[amount] + [missing]', row)).toBe(1000);
  });

  it('accepts a comma decimal separator', () => {
    expect(evaluateFormula('[x] * 2', { x: '1,5' })).toBe(3);
  });

  it('returns null on division by zero instead of Infinity', () => {
    expect(evaluateFormula('[amount] / [zero]', { amount: '10', zero: '0' })).toBeNull();
  });

  it('returns null when a referenced cell is not a number', () => {
    expect(evaluateFormula('[note] + 1', row)).toBeNull();
  });

  it('returns null for a malformed expression instead of throwing', () => {
    expect(evaluateFormula('[amount] +', row)).toBeNull();
    expect(evaluateFormula('([amount]', row)).toBeNull();
  });

  it('does not execute code embedded in the expression', () => {
    // Ключевое свойство: выражение разбирается, а не исполняется.
    expect(evaluateFormula('process.exit(1)', row)).toBeNull();
    expect(evaluateFormula('[amount].constructor', row)).toBeNull();
  });
});

describe('tokenizeFormula', () => {
  it('rejects characters outside the supported grammar', () => {
    expect(() => tokenizeFormula('[a] % 2')).toThrow(FormulaError);
  });

  it('rejects an over-long expression', () => {
    expect(() => tokenizeFormula('1+'.repeat(400))).toThrow(/too long/);
  });
});

describe('assertValidFormula', () => {
  it('accepts a formula over known columns', () => {
    expect(() => assertValidFormula('[a] + [b]', ['a', 'b'])).not.toThrow();
  });

  it('rejects a reference to a missing column', () => {
    expect(() => assertValidFormula('[a] + [ghost]', ['a'])).toThrow(/Column not found/);
  });

  it('rejects unbalanced parentheses', () => {
    expect(() => assertValidFormula('([a] + 1', ['a'])).toThrow(/parenthesis/);
  });

  it('rejects an empty formula', () => {
    expect(() => assertValidFormula('   ', [])).toThrow(/is empty/);
  });
});

describe('evaluateFormula v2 grammar', () => {
  const row = {
    amount: 1250.5,
    qty: 3,
    rate: '0.2',
    category: 'Еда',
    paid: true,
    date: '2026-09-15',
    empty: '',
  };

  it('supports unary minus, power and percent literals', () => {
    expect(evaluateFormula('-[qty] + 2 ^ 3 ^ 2', row)).toBe(509);
    expect(evaluateFormula('[amount] * 20%', row)).toBeCloseTo(250.1);
    expect(evaluateFormula('([amount])%', row)).toBeCloseTo(12.505);
  });

  it('rounds and takes absolute values', () => {
    expect(evaluateFormula('ROUND([amount], 0)', row)).toBe(1251);
    expect(evaluateFormula('ROUNDDOWN([amount] / 1000, 1)', row)).toBe(1.2);
    expect(evaluateFormula('ROUNDUP(-1.21, 1)', row)).toBe(-1.3);
    expect(evaluateFormula('ABS(-[qty])', row)).toBe(3);
  });

  it('rounds a half away from zero, on the decimal shown, as spreadsheets do', () => {
    const spent = { amount: -12.5, fee: -10.125 };
    // An expense is negative: its half goes down, as a refund's goes up.
    expect(evaluateFormula('ROUND([amount], 0)', spent)).toBe(-13);
    expect(evaluateFormula('ROUND(-[amount], 0)', spent)).toBe(13);
    expect(evaluateFormula('ROUND([fee], 2)', spent)).toBe(-10.13);
    // 1.005 and 2.675 are a hair below in binary; the user sees, and rounds, the decimal.
    expect(evaluateFormula('ROUND(1.005, 2)', spent)).toBe(1.01);
    expect(evaluateFormula('ROUND(2.675, 2)', spent)).toBe(2.68);
    expect(evaluateFormula('ROUNDUP(0.1 + 0.2, 1)', spent)).toBe(0.3);
    expect(evaluateFormula('ROUNDDOWN(4.35 * 100, 0)', spent)).toBe(435);
    expect(evaluateFormula('ROUND(-1250, -2)', spent)).toBe(-1300);
    expect(evaluateFormula('ROUNDDOWN(1299, -2)', spent)).toBe(1200);
    // A small negative rounded away is 0, not -0.
    expect(Object.is(evaluateFormula('ROUND(-0.4)', spent), 0)).toBe(true);
    expect(Object.is(evaluateFormula('ROUNDDOWN(-0.4)', spent), 0)).toBe(true);
  });

  it('leaves a value with nothing to round as it is', () => {
    expect(evaluateFormula('ROUND(1234567890123456, 0)', row)).toBe(1234567890123456);
    expect(evaluateFormula('ROUND(1.5, 400)', row)).toBe(1.5);
    expect(evaluateFormula('ROUND(-1200, -2)', row)).toBe(-1200);
  });

  it('rounds a sum whose binary noise vanishes once scaled, as the decimal it shows', () => {
    // 1.1 + 2.2 is 3.3000000000000003, yet exactly 330 times 100.
    const row = { net: 1.1, tax: 2.2, paid: 3.3 };
    expect(evaluateFormula('ROUND([net] + [tax], 2)', row)).toBe(3.3);
    expect(evaluateFormula('ROUNDUP([net] + [tax], 2)', row)).toBe(3.3);
    expect(evaluateFormula('ROUNDDOWN([net] + [tax], 2)', row)).toBe(3.3);
    expect(evaluateFormula('IF(ROUND([net] + [tax], 2) = [paid], "paid", "open")', row)).toBe('paid');
  });

  it('aggregates its arguments and ignores blanks', () => {
    expect(evaluateFormula('SUM([amount], [qty], [empty])', row)).toBe(1253.5);
    expect(evaluateFormula('AVERAGE([qty], [empty], 5)', row)).toBe(4);
    expect(evaluateFormula('MIN([amount], [qty])', row)).toBe(3);
    expect(evaluateFormula('COUNT([amount], [category], [empty])', row)).toBe(1);
    expect(evaluateFormula('COUNTA([amount], [category], [empty])', row)).toBe(2);
  });

  it('compares numbers numerically and text case-insensitively', () => {
    expect(evaluateFormula('[amount] > 1000', row)).toBe(true);
    expect(evaluateFormula('[rate] <= 0.2', row)).toBe(true);
    expect(evaluateFormula('[category] = "еда"', row)).toBe(true);
    expect(evaluateFormula('[category] <> "Еда"', row)).toBe(false);
  });

  it('branches with IF, IFS, AND, OR and NOT', () => {
    expect(evaluateFormula('IF([amount] > 1000, "big", "small")', row)).toBe('big');
    expect(evaluateFormula('IF([paid], [amount], 0)', row)).toBe(1250.5);
    expect(evaluateFormula('IFS([qty] > 5, "many", [qty] > 2, "some", TRUE, "few")', row)).toBe(
      'some',
    );
    expect(evaluateFormula('AND([paid], [qty] > 1)', row)).toBe(true);
    expect(evaluateFormula('OR([qty] > 10, NOT([paid]))', row)).toBe(false);
    expect(evaluateFormula('IF([qty] > 10, "x")', row)).toBeNull();
  });

  it('does not evaluate the branch it does not take', () => {
    expect(evaluateFormula('IF(TRUE, 1, [amount] / 0)', row)).toBe(1);
    expect(evaluateFormula('IFERROR([amount] / 0, "n/a")', row)).toBe('n/a');
  });

  it('works with text', () => {
    expect(evaluateFormula('[category] & " · " & [qty]', row)).toBe('Еда · 3');
    expect(evaluateFormula('CONCAT(UPPER("ab"), LOWER("CD"))', row)).toBe('ABcd');
    expect(evaluateFormula('LEN(TRIM("  a  b "))', row)).toBe(3);
    expect(evaluateFormula('LEFT([category], 1) & RIGHT([category], 2)', row)).toBe('Еда');
    expect(evaluateFormula('"say ""hi"""', row)).toBe('say "hi"');
    expect(evaluateFormula('ISBLANK([empty])', row)).toBe(true);
  });

  it('works with dates', () => {
    expect(evaluateFormula('YEAR([date]) & "-" & MONTH([date])', row)).toBe('2026-9');
    expect(evaluateFormula('DAY([date])', row)).toBe(15);
    expect(evaluateFormula('DAYS("2026-09-30", [date])', row)).toBe(15);
    expect(evaluateFormula('EOMONTH([date], 1)', row)).toBe('2026-10-31');
    expect(evaluateFormula('TODAY()', row)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('reads a DD.MM.YYYY cell day first, as filters and sorting do (#1899)', () => {
    const dotted = { paid: '05.03.2026', due: '20.03.2026' };
    expect(evaluateFormula('MONTH([paid])', dotted)).toBe(3);
    expect(evaluateFormula('DAY([paid])', dotted)).toBe(5);
    expect(evaluateFormula('DAYS([due], [paid])', dotted)).toBe(15);
    expect(evaluateFormula('EOMONTH([paid], 0)', dotted)).toBe('2026-03-31');
  });

  it('refuses a day or month out of range instead of rolling it over (#1899)', () => {
    const odd = { monthFirst: '05.13.2026', noDay: '00.03.2026', leap: '29.02.2026' };
    expect(evaluateFormula('MONTH([monthFirst])', odd)).toBeNull();
    expect(evaluateFormula('EOMONTH([noDay], 0)', odd)).toBeNull();
    expect(evaluateFormula('DAY([leap])', odd)).toBeNull();
    expect(evaluateFormula('DAY("29.02.2028")', odd)).toBe(29);
  });

  it('reads a one-digit day or month and a time after it day first, and refuses other dotted dates (#1899)', () => {
    const cells = { short: '5.3.2026', timed: '05.03.2026 10:00', twoDigitYear: '05.03.26' };
    expect(evaluateFormula('MONTH([short])', cells)).toBe(3);
    expect(evaluateFormula('DAY([short])', cells)).toBe(5);
    expect(evaluateFormula('MONTH([timed])', cells)).toBe(3);
    expect(evaluateFormula('MONTH([twoDigitYear])', cells)).toBeNull();
  });

  it('accepts a semicolon as an argument separator and lowercase function names', () => {
    expect(evaluateFormula('round([amount]; 1)', row)).toBe(1250.5);
  });

  it('reports the failure reason for the editor preview', () => {
    expect(evaluateFormulaDetailed('[amount] / 0', row)).toEqual({
      value: null,
      error: 'Division by zero',
    });
    expect(evaluateFormulaDetailed('[category] + 1', row).error).toMatch(/Non-numeric/);
  });
});

describe('assertValidFormula v2', () => {
  it('rejects unknown functions and wrong arity', () => {
    expect(() => assertValidFormula('FOO([a])', ['a'])).toThrow(/Unknown function/);
    expect(() => assertValidFormula('ROUND([a], 1, 2)', ['a'])).toThrow(/number of arguments/);
    expect(() => assertValidFormula('TODAY(1)', [])).toThrow(/number of arguments/);
  });

  it('rejects a bare identifier that is not TRUE/FALSE', () => {
    expect(() => assertValidFormula('amount + 1', ['amount'])).toThrow(/Unknown name/);
  });

  it('still rejects a stray percent sign', () => {
    expect(() => tokenizeFormula('% 2')).toThrow(FormulaError);
  });
});

describe('static analysis', () => {
  it('collects referenced columns once each', () => {
    expect(collectFieldRefs('[a] + IF([b] > 1, [a], [c])')).toEqual(['a', 'b', 'c']);
  });

  it('infers the result type from the expression shape', () => {
    const types = { amount: 'number' as const, name: 'text' as const, date: 'date' as const };
    expect(inferFormulaResultType('[amount] * 2', types)).toBe('number');
    expect(inferFormulaResultType('[amount] > 2', types)).toBe('boolean');
    expect(inferFormulaResultType('[name] & "!"', types)).toBe('text');
    expect(inferFormulaResultType('IF([amount] > 2, [name], "")', types)).toBe('text');
    expect(inferFormulaResultType('IFERROR([amount] / 0, 0)', types)).toBe('number');
    expect(inferFormulaResultType('EOMONTH([date], 0)', types)).toBe('date');
    expect(inferFormulaResultType('YEAR([date])', types)).toBe('number');
    expect(inferFormulaResultType('[date]', types)).toBe('date');
  });
});
