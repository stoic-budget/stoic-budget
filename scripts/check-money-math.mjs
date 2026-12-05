#!/usr/bin/env node
// Keeps money arithmetic in one place, the core in packages/contracts/src/money: a file may
// not gain a rounding helper or a rounding of its own, a toFixed, a day cut from an instant,
// a currency format or a rate lookup. What is there already may stay and shrink. A line that
// rounds something else (a percentage, a size) says so with a `// not money` comment.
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

export const KINDS = [
  { kind: 'rounding helper', pattern: /\b(?:function|const)\s+round\w*\s*(?:=|\()/g },
  {
    kind: 'rounding by hand',
    pattern: /Math\.(?:round|floor|ceil|trunc)\(.*[*/]\s*(?:100|1000|10000|1e[2-4])\b/g,
  },
  { kind: 'toFixed', pattern: /\.toFixed\(\s*[234]\s*\)/g },
  {
    kind: 'day cut from an instant',
    pattern: /toISOString\(\)\s*\.\s*(?:slice\(\s*0\s*,\s*(?:7|10)\s*\)|split\(\s*['"]T['"]\s*\))/g,
  },
  {
    kind: 'own currency format',
    pattern: /style:\s*['"]currency['"]/g,
    except: /^frontend\/app\/lib\/format-money\.ts$/,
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
  const lines = source
    .split('\n')
    .filter(line => !(isCommentOnly(line) || /\/\/ not money\b/.test(line)));
  const counts = {};
  for (const { kind, pattern, except } of KINDS) {
    if (except?.test(file)) continue;
    const count = lines.reduce((total, line) => total + (line.match(pattern)?.length ?? 0), 0);
    if (count > 0) counts[kind] = count;
  }
  return counts;
}

/** Files where a kind is new or grew: `[{ file, kind, count, before }]`. */
export function findMoneyMath(cwd, options) {
  return changedFiles(cwd, options)
    .filter(({ file }) => isChecked(file))
    .flatMap(({ file, befores, after }) => {
      const earlier = befores.map(source => countMoneyMath(source, file));
      return Object.entries(countMoneyMath(after, file))
        .map(([kind, count]) => ({
          file,
          kind,
          count,
          before: Math.max(0, ...earlier.map(counts => counts[kind] ?? 0)),
        }))
        .filter(({ count, before }) => count > before);
    });
}

export function report(found) {
  return [
    '✖ Money arithmetic belongs in the core.',
    '',
    ...found.map(({ file, kind, count, before }) => `  ${file}: ${kind} ${count} (was ${before})`),
    '',
    'Use packages/contracts/src/money (through common/utils/money.util), the formatter in',
    'frontend/app/lib/format-money, the day helpers and the exchange-rate converters.',
    'A line that rounds something else says so: `// not money`.',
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
