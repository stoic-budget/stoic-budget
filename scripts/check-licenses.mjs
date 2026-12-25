// Fails when any installed dependency is under a license outside ALLOWED.
// Run: npm run licenses:check. It runs in CI, in `npm test` and before a push.
//
// Each package tree (root, backend, frontend, website) is read from its
// node_modules: the `license` field of every package.json. SPDX expressions are
// evaluated: `A OR B` passes if either side is allowed, `A AND B` only if both
// are. A trailing `*` is ignored. A custom or missing license never passes, unless
// UNDECLARED names it. PACKAGE_EXCEPTIONS allows one license to one package only.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TREES = ['.', 'backend', 'frontend', 'website'];

/** Free software licenses the project accepts in its dependencies. */
export const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'Unlicense',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Zlib',
  // MIT without the attribution clause (nodemailer, @csstools/*)
  'MIT-0',
  // weak, file-level copyleft: lightningcss (inside Vite), web-push, @vercel/og
  'MPL-2.0',
  // the libvips binary inside sharp
  'LGPL-3.0-or-later',
  // argparse, a js-yaml dependency
  'Python-2.0',
  'PSF-2.0',
  // caniuse-lite, the browser data behind browserslist
  'CC-BY-4.0',
]);

/**
 * A license allowed for one package in one tree only, not for every dependency.
 * Keyed by package name, so a version bump keeps it; any other package under the
 * same license still fails.
 */
const PACKAGE_EXCEPTIONS = [
  // the HEIC decoder (WebAssembly) behind heic-decode, which reads iPhone receipt
  // photos on the server; approved by the maintainer on 2026-12-25
  { tree: 'backend', name: 'libheif-js', license: 'LGPL-3.0' },
];

/** Whether `name@version` in `tree` may carry `license`: by ALLOWED, or by its own exception. */
export function isAllowedFor(tree, nameAtVersion, license) {
  const name = nameAtVersion.slice(0, nameAtVersion.lastIndexOf('@'));
  return (
    isAllowed(license) ||
    PACKAGE_EXCEPTIONS.some(
      exception =>
        exception.tree === tree && exception.name === name && exception.license === license,
    )
  );
}

/** Packages that declare no license in package.json, read by hand from their files. */
const UNDECLARED = {
  'pause@0.0.1': 'MIT', // Readme.md
  'require-like@0.1.2': 'MIT', // License
};

const tokenize = expression =>
  expression
    .replace(/[()]/g, match => ` ${match} `)
    .split(/\s+/)
    .filter(Boolean);

/** Evaluates an SPDX expression against ALLOWED. */
export function isAllowed(expression) {
  const tokens = tokenize(String(expression));
  let position = 0;
  const atom = () => {
    const token = tokens[position++];
    if (token === '(') {
      const value = anyOf();
      position++; // ')'
      return value;
    }
    if (tokens[position] === 'WITH') position += 2; // an exception never narrows a grant
    return ALLOWED.has(String(token).replace(/\*$/, ''));
  };
  const allOf = () => {
    let value = atom();
    while (tokens[position] === 'AND') {
      position++;
      value = atom() && value;
    }
    return value;
  };
  function anyOf() {
    let value = allOf();
    while (tokens[position] === 'OR') {
      position++;
      value = allOf() || value;
    }
    return value;
  }
  return tokens.length > 0 && anyOf() && position >= tokens.length;
}

/** The license a package.json declares, including the old object and array forms. */
export function licenseOf({ name, version, license, licenses }) {
  const declared = [license ?? licenses ?? []]
    .flat()
    .map(entry => (typeof entry === 'string' ? entry : entry?.type))
    .filter(Boolean);
  return declared.join(' OR ') || (UNDECLARED[`${name}@${version}`] ?? 'UNKNOWN');
}

const readDir = dir => (existsSync(dir) ? readdirSync(dir) : []);

/** Every package under `start/node_modules`, nested ones included, as name@version. */
export function scan(start) {
  const packages = new Map();
  const seen = new Set();
  const walk = modules => {
    for (const entry of readDir(modules)) {
      if (entry.startsWith('.')) continue;
      const dir = path.join(modules, entry);
      if (entry.startsWith('@')) {
        walk(dir);
        continue;
      }
      const manifest = path.join(dir, 'package.json');
      if (!existsSync(manifest)) continue;
      const real = realpathSync(dir);
      if (seen.has(real)) continue;
      seen.add(real);
      // some publishers save package.json with a byte order mark
      const info = JSON.parse(readFileSync(manifest, 'utf8').replace(/^\uFEFF/, ''));
      if (!info.private) packages.set(`${info.name}@${info.version}`, licenseOf(info));
      walk(path.join(dir, 'node_modules'));
    }
  };
  walk(path.join(start, 'node_modules'));
  return packages;
}

function main() {
  const problems = [];
  for (const tree of TREES) {
    const start = path.join(ROOT, tree);
    const packages = scan(start);
    if (packages.size === 0) {
      // CI installs every tree. A local push may not have the website installed, and the
      // Docker dev stack leaves an empty node_modules on the host for each of its volumes.
      if (process.env.CI) problems.push(`${tree}: node_modules holds no packages`);
      else console.warn(`licenses: skipped ${tree} (not installed)`);
      continue;
    }
    for (const [name, license] of packages) {
      if (!isAllowedFor(tree, name, license)) problems.push(`${tree}: ${name} (${license})`);
    }
  }
  if (problems.length > 0) {
    console.error('✖ Dependencies under a license outside the allowlist:');
    for (const problem of problems) {
      console.error(`  ${problem}`);
    }
    console.error(
      'Replace the package, or add its license to ALLOWED in scripts/check-licenses.mjs.',
    );
    process.exitCode = 1;
    return;
  }
  console.log(`licenses: every dependency is under an allowed license (${TREES.join(', ')})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
