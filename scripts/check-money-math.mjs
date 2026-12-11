#!/usr/bin/env node
// Keeps money arithmetic in one place, the core in packages/contracts/src/money: a file may
// not gain a rounding helper or a rounding of its own, a toFixed, a day cut from an instant,
// a currency format, a rate lookup or a decimal-comma parse of typed input. What is there already may stay and shrink. A line that
// rounds something else (a percentage, a size) says so with a `// not money: <why>` comment, at the
// end of the line or alone on the line above.
//
//   node scripts/check-money-math.mjs --staged       pre-commit
//   node scripts/check-money-math.mjs --base <ref>   CI
import { fileURLToPath } from 'node:url';
import { changedFiles, isCommentOnly } from './check-file-size.mjs';

const APP_CODE = /^(backend\/src|frontend\/app)\/.*\.tsx?$/;
const EXEMPT = [
  /\.(test|spec)\.tsx?$/,
  /\/(__tests__|test)\//,
  /^backend\/src\/(contracts|migrations)\//,
  /^frontend\/app\/lib\/contracts\//,
  // Statement parsing reads documents, with its own rules and golden files.
  /^backend\/src\/modules\/parsing\//,
];

// A cut day moves money where rows are dated, priced or put into periods.
const MONEY_AREAS =
  'accounts|advice|balance|bank-sync|budgets|categories|crypto|custom-tables|dashboard|data-entry|datev|e-invoices|entity-imports|exchange-rates|forecast|goals|holdings|import|insights|investments|invoices|ledger|loans|net-worth|pay-period|payables|payees|peppol|receipts|reports|review|review-inbox|roi|rules|smb|statements|subscriptions|tags|tax|tax-pack|transactions|wallets';
const MONEY_CODE = new RegExp(
  `^(backend/src/modules/(${MONEY_AREAS})/|frontend/app/\\(main\\)/(${MONEY_AREAS}|statements)/)`,
);

const NOT_MONEY = /\/\/ not money\b/;

export const KINDS = [
  {
    // A function, not a value that happens to be called `rounded`.
    kind: 'rounding helper',
    pattern:
      /\bfunction\s+round\w*\s*[(<]|\bconst\s+round\w*\s*=\s*(?:function\b|\w+\s*=>|\([^()]*\)\s*(?::\s*[\w[\]| ]+)?=>)/g,
  },
  {
    // Rounding to decimals: scaled up, rounded, scaled back by the same figure; or by a step.
    kind: 'rounding by hand',
    pattern: [
      /Math\.(?:round|floor|ceil|trunc)\(.*\*\s*(100|1000|10000|1e[2-4])\)+\s*\/\s*\1\b/g,
      /Math\.(?:floor|trunc)\(.*\*\s*(?:100|1000|10000|1e[2-4])\s*\+\s*0?\.5\)\s*\/\s*(?:100|1000|10000|1e[2-4])\b/g,
      /Math\.(?:round|floor|ceil|trunc)\(.*\/\s*0?\.0+1\)\s*\*\s*0?\.0+1\b/g,
    ],
  },
  { kind: 'toFixed', pattern: /\.toFixed\(\s*2\s*\)/g, skip: /score|confidence|percent|\bMB\b/i },
  {
    kind: 'day cut from an instant',
    only: MONEY_CODE,
    pattern:
      /toISOString\(\)\s*\.\s*(?:(?:slice|substring)\(\s*0\s*,\s*(?:7|10)\s*\)|split\(\s*['"]T['"]\s*\))/g,
  },
  {
    kind: 'own currency format',
    pattern: /style:\s*['"]currency['"]/g,
    except: /^(frontend\/app\/lib|backend\/src\/common\/utils)\/format-money(\.util)?\.ts$/,
  },
  {
    // A comma turned into a point by hand: typed money goes through `readTypedMoney`.
    kind: 'own typed-number parse',
    only: /^frontend\/app\//,
    pattern: /\.replace(?:All)?\(\s*(?:(['"]),\1|\/,\/g?)\s*,\s*(['"])\.\2\s*\)/g,
  },
  {
    // The core's reading without the currency's guard: "1,500" is 1.5 here and 1500 in another form.
    kind: 'direct parseTypedAmount',
    only: /^frontend\/app\//,
    pattern: /\bparseTypedAmount\(/g,
    except: /^frontend\/app\/lib\/typed-money\.ts$/,
  },
  {
    kind: 'own rate lookup',
    pattern: /\.(?:getRate|getRateOrNull|getRateQuote|getRateCurve|bulkConvert)\(/g,
    except: /^backend\/src\/modules\/exchange-rates\//,
  },
];

export function isChecked(file) {
  return APP_CODE.test(file) && !EXEMPT.some(pattern => pattern.test(file));
}

/** How often the source does each kind of its own money arithmetic: `{ kind: count }`. */
export function countMoneyMath(source, file) {
  // The marker sits at the end of the line, or alone on the line above it (a formatter moves a
  // trailing comment off a function's opening line).
  const lines = source
    .split('\n')
    .filter(
      (line, index, all) =>
        !(
          isCommentOnly(line) ||
          NOT_MONEY.test(line) ||
          (index > 0 && isCommentOnly(all[index - 1]) && NOT_MONEY.test(all[index - 1]))
        ),
    );
  const counts = {};
  for (const { kind, pattern, except, only, skip } of KINDS) {
    if (except?.test(file) || (only && !only.test(file))) continue;
    // A chain broken over lines (`Math.round(x * 100)` then `/ 100`) is read as one.
    const code = lines
      .filter(line => !skip?.test(line))
      .join('\n')
      .replace(/\n\s*(?=[./*+])/g, ' ');
    const count = [pattern]
      .flat()
      .reduce((total, one) => total + (code.match(one)?.length ?? 0), 0);
    if (count > 0) counts[kind] = count;
  }
  return counts;
}

/**
 * Files where a kind is new or grew, for the kinds whose total over the changed files grew:
 * a function moved from one file to another adds nothing. `[{ file, kind, count, before }]`.
 */
export function findMoneyMath(cwd, options) {
  const rows = changedFiles(cwd, options)
    .filter(({ file }) => isChecked(file))
    .flatMap(({ file, befores, after }) => {
      const earlier = befores.map(source => countMoneyMath(source, file));
      const now = countMoneyMath(after, file);
      return KINDS.map(({ kind }) => ({
        file,
        kind,
        count: now[kind] ?? 0,
        before: Math.max(0, ...earlier.map(counts => counts[kind] ?? 0)),
      }));
    });
  const growth = new Map();
  for (const { kind, count, before } of rows) {
    growth.set(kind, (growth.get(kind) ?? 0) + count - before);
  }
  return rows.filter(({ kind, count, before }) => count > before && growth.get(kind) > 0);
}

export function report(found) {
  return [
    '✖ Money arithmetic belongs in the core.',
    '',
    ...found.map(({ file, kind, count, before }) => `  ${file}: ${kind} ${count} (was ${before})`),
    '',
    'Use packages/contracts/src/money (through common/utils/money.util), the formatter in',
    'frontend/app/lib/format-money, readTypedMoney (lib/typed-money) for typed amounts, the day',
    'helpers and the exchange-rate converters.',
    'A line that does something else (a percentage, a rate) says so: `// not money`.',
  ].join('\n');
}

function main(argv) {
  const staged = argv.includes('--staged');
  const baseIndex = argv.indexOf('--base');
  const base = baseIndex === -1 ? null : argv[baseIndex + 1];
  if (!(staged || base)) {
    console.error('Usage: check-money-math.mjs --staged | --base <ref>');
    return 2;
  }
  const found = findMoneyMath(process.cwd(), { staged, base });
  if (found.length === 0) {
    return 0;
  }
  console.error(report(found));
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
