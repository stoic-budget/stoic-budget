#!/usr/bin/env node
/**
 * Copies the Lucide drawings the interface uses out of the icon picker's catalogue
 * (public/icons/lucide/) into app/components/icons/drawings.json, so the app bundles
 * those and not all two thousand. Run it after naming a new drawing in a `line('…')` call.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const iconsDir = join(root, 'app/components/icons');
const version = readFileSync(join(root, 'app/lib/icons/lucide-version.ts'), 'utf8').match(
  /LUCIDE_VERSION = '([^']+)'/,
)[1];
const catalogue = JSON.parse(
  readFileSync(join(root, 'public/icons/lucide', version, 'nodes.json'), 'utf8'),
);

const source = readdirSync(iconsDir)
  .filter(file => file.endsWith('.tsx') && !file.endsWith('.test.tsx'))
  .map(file => readFileSync(join(iconsDir, file), 'utf8'))
  .join('\n');
const names = [
  ...new Set([...source.matchAll(/\bline\('([a-z0-9-]+)'/g)].map(match => match[1])),
].sort();

const missing = names.filter(name => !catalogue[name]);
if (missing.length > 0) {
  console.error(`Not in Lucide ${version}: ${missing.join(', ')}`);
  process.exit(1);
}

const lines = names.map(name => `  ${JSON.stringify(name)}: ${JSON.stringify(catalogue[name])}`);
writeFileSync(join(iconsDir, 'drawings.json'), `{\n${lines.join(',\n')}\n}\n`);
console.log(`${names.length} drawings from Lucide ${version}`);
