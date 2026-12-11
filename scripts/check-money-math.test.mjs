import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { countMoneyMath, findMoneyMath, isChecked, report } from './check-money-math.mjs';

const OLD = 'backend/src/modules/reports/old.util.ts';
const NEW = 'frontend/app/components/new.ts';
const rounding = 'const total = Math.round(sum * 100) / 100;\n';

function makeRepo() {
  const root = mkdtempSync(path.join(tmpdir(), 'money-math-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'member-1@example.com');
  git('config', 'user.name', 'Member One');
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  write(OLD, rounding.repeat(2));
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  return { root, git, write };
}

test('names each way money gets its own arithmetic', () => {
  for (const [line, kind] of [
    ['const round2 = (value: number) => value;', 'rounding helper'],
    ['function roundTotal(value: number) {', 'rounding helper'],
    ['return Math.round(value * 100) / 100;', 'rounding by hand'],
    ['return Math.ceil(value * 1000) / 1000;', 'rounding by hand'],
    [
      'return Math.round(rows.reduce((sum, row) => sum + row.value, 0) * 100) / 100;',
      'rounding by hand',
    ],
    ['return Math.round(x / 0.01) * 0.01;', 'rounding by hand'],
    ['return Math.floor(x * 100 + 0.5) / 100;', 'rounding by hand'],
    ['return Math.round(amount * 100)\n  / 100;', 'rounding by hand'],
    ['const day = date.toISOString()\n  .slice(0, 10);', 'day cut from an instant'],
    ['const day = date.toISOString().substring(0, 10);', 'day cut from an instant'],
    ['export const round2 = (value: number) => value;', 'rounding helper'],
    ['const roundTo = (value: number, digits: number): number =>', 'rounding helper'],
    ['amount.toFixed(2)', 'toFixed'],
    ['date.toISOString().slice(0, 10)', 'day cut from an instant'],
    ["date.toISOString().split('T')[0]", 'day cut from an instant'],
    ["new Intl.NumberFormat(locale, { style: 'currency', currency })", 'own currency format'],
    ['await rates.getRateOrNull(from, to)', 'own rate lookup'],
  ]) {
    assert.deepEqual(countMoneyMath(line, OLD), { [kind]: 1 }, line);
  }
});

test('refuses a direct parseTypedAmount call outside readTypedMoney', () => {
  const line = 'const value = parseTypedAmount(figure, 3);';
  assert.deepEqual(countMoneyMath(line, NEW), { 'direct parseTypedAmount': 1 });
  assert.deepEqual(countMoneyMath(`${line} // not money: a quantity`, NEW), {});
  assert.deepEqual(countMoneyMath(line, 'frontend/app/lib/typed-money.ts'), {});
  assert.equal(isChecked('frontend/app/lib/contracts/money/typed.ts'), false);
  assert.deepEqual(countMoneyMath(line, OLD), {});
  assert.deepEqual(countMoneyMath("import { parseTypedAmount } from './typed';", NEW), {});
});

test('refuses a hand-rolled decimal-comma parse of typed input in the frontend', () => {
  for (const line of [
    "const value = Number(text.replace(',', '.'));",
    'Number(text.replace(/,/g, "."))',
    "text.replaceAll(',', '.')",
  ]) {
    assert.deepEqual(countMoneyMath(line, NEW), { 'own typed-number parse': 1 }, line);
    assert.deepEqual(countMoneyMath(`${line} // not money: a rate`, NEW), {}, line);
    // The backend reads documents and files, not a form field.
    assert.deepEqual(countMoneyMath(line, OLD), {}, line);
  }
  assert.deepEqual(countMoneyMath("text.replace('.', ',')", NEW), {});
});

test('leaves alone calls of the core, comments and a line marked as not money', () => {
  for (const line of [
    // A value named after what was done to it is not a helper.
    'const rounded = roundToCurrency(value, currency);',
    'const rounded = round2(income);',
    'const roundedTotal = (net + tax);',
    // Neither a percentage nor a clock is money rounded by hand.
    'const percent = Math.round(share * 100);',
    'const seconds = Math.floor(Date.now() / 1000);',
    'timeToExpire: Math.ceil(timeToExpire / 1000),',
    'reason: `ngram-score:${score.toFixed(3)}`,',
    'roundToCurrency(value, currency)',
    'Math.round(width / 2)',
    '// Math.round(value * 100) / 100 used to live here',
    'const percent = Math.round(share * 100); // not money',
  ]) {
    assert.deepEqual(countMoneyMath(line, OLD), {}, line);
  }
});

test('reads a not-money comment on the line above, for a function a formatter keeps apart', () => {
  const helper = 'function round(value: number, decimals: number): number {\n  return value;\n}\n';
  assert.deepEqual(countMoneyMath(helper, OLD), { 'rounding helper': 1 });
  assert.deepEqual(countMoneyMath(`// not money: quantities\n${helper}`, OLD), {});
  // Only a comment of its own covers the next line, not a marker closing a line of code.
  assert.deepEqual(countMoneyMath(`const a = 1; // not money\n${helper}`, OLD), {
    'rounding helper': 1,
  });
});

test('leaves a score, a percentage and a file size to their own toFixed', () => {
  for (const line of [
    'confidence: Number(best.score.toFixed(2)),',
    '{Math.abs(percent).toFixed(2)}%',
    '{(file.size / 1024 / 1024).toFixed(2)} MB',
  ]) {
    assert.deepEqual(countMoneyMath(line, OLD), {}, line);
  }
});

test('watches cut days only where a day can move money', () => {
  const line = 'const day = date.toISOString().slice(0, 10);';
  for (const file of [
    'backend/src/modules/ledger/ledger-entries.service.ts',
    'frontend/app/(main)/net-worth/components/range.ts',
  ]) {
    assert.deepEqual(countMoneyMath(line, file), { 'day cut from an instant': 1 }, file);
  }
  for (const file of [
    'backend/src/modules/calendar-feed/ics-writer.ts',
    'backend/src/modules/storage/storage-versions.service.ts',
    'frontend/app/components/new.ts',
  ]) {
    assert.deepEqual(countMoneyMath(line, file), {}, file);
  }
});

test('lets the exchange-rate module look rates up', () => {
  const file = 'backend/src/modules/exchange-rates/day-converter.ts';
  assert.deepEqual(countMoneyMath('rates.getRateOrNull(a, b)', file), {});
});

test('checks app code, not the core, its copies, tests, migrations or parsing', () => {
  assert.equal(isChecked(OLD), true);
  assert.equal(isChecked(NEW), true);
  for (const file of [
    'packages/contracts/src/money/minor.ts',
    'backend/src/contracts/money/minor.ts',
    'frontend/app/lib/contracts/money/minor.ts',
    'frontend/app/lib/format-money.test.ts',
    'backend/@tests/unit/money/amount.spec.ts',
    'backend/src/migrations/1-Round.ts',
    'backend/src/modules/parsing/helpers/amount.ts',
    'scripts/seed.ts',
  ]) {
    assert.equal(isChecked(file), false, file);
  }
});

test('refuses a new file with its own rounding, lets a clean one in', () => {
  const { root, git, write } = makeRepo();
  write(NEW, 'export const clean = 1;\n');
  git('add', '-A');
  assert.deepEqual(findMoneyMath(root, { staged: true }), []);

  write(NEW, rounding);
  git('add', '-A');
  assert.deepEqual(findMoneyMath(root, { staged: true }), [
    { file: NEW, kind: 'rounding by hand', count: 1, before: 0 },
  ]);
});

test('lets an old file change while no kind grows, and does not let kinds be traded', () => {
  const { root, git, write } = makeRepo();
  write(OLD, rounding.repeat(2).concat('export const label = 1;\n'));
  git('add', '-A');
  assert.deepEqual(findMoneyMath(root, { staged: true }), []);

  write(OLD, rounding.concat('value.toFixed(2);\n'));
  git('add', '-A');
  assert.deepEqual(findMoneyMath(root, { staged: true }), [
    { file: OLD, kind: 'toFixed', count: 1, before: 0 },
  ]);
});

test('lets a function move to a new file, but not be copied there', () => {
  const { root, git, write } = makeRepo();
  write(OLD, rounding);
  write(NEW, rounding);
  git('add', '-A');
  assert.deepEqual(findMoneyMath(root, { staged: true }), []);

  write(OLD, rounding.repeat(2));
  git('add', '-A');
  assert.deepEqual(findMoneyMath(root, { staged: true }), [
    { file: NEW, kind: 'rounding by hand', count: 1, before: 0 },
  ]);
});

test('compares a branch against its base', () => {
  const { root, git, write } = makeRepo();
  git('checkout', '-q', '-b', 'work');
  write(OLD, rounding.repeat(3));
  git('commit', '-q', '-am', 'more');
  const found = findMoneyMath(root, { base: 'main' });
  assert.deepEqual(found, [{ file: OLD, kind: 'rounding by hand', count: 3, before: 2 }]);
  assert.match(report(found), /packages\/contracts\/src\/money/);
});
