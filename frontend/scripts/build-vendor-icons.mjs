/**
 * Downloads the mark of every brand in app/vendor-icons/brands.ts from a pinned
 * simple-icons release (CC0-1.0, see THIRD_PARTY_NOTICES.md) into
 * public/images/vendor-icons, and removes marks no brand names any more.
 *
 *   node scripts/build-vendor-icons.mjs
 *
 * The package is not a dependency: it carries every brand, we ship a few.
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { BRANDS } from '../app/vendor-icons/brands.ts';

const VERSION = '16.41.0';
const OUT = new URL('../public/images/vendor-icons/', import.meta.url);

await mkdir(OUT, { recursive: true });
const wanted = new Set(BRANDS.map(brand => `${brand.slug}.svg`));
for (const file of await readdir(OUT)) {
  if (!wanted.has(file)) {
    await rm(new URL(file, OUT));
  }
}
for (const file of wanted) {
  const response = await fetch(
    `https://cdn.jsdelivr.net/npm/simple-icons@${VERSION}/icons/${file}`,
  );
  if (!response.ok) {
    throw new Error(`${file}: ${response.status}`);
  }
  const svg = await response.text();
  if (
    !/^<svg [^>]*viewBox="0 0 24 24"[^>]*><title>[^<]*<\/title><path d="[^"]+"\/><\/svg>\s*$/.test(
      svg,
    )
  ) {
    throw new Error(`${file}: not a plain one-path mark`);
  }
  await writeFile(new URL(file, OUT), svg);
}
console.log(`${wanted.size} marks from simple-icons ${VERSION}`);
