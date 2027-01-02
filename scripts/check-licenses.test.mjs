import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { isAllowed, isAllowedFor, licenseOf, scan } from './check-licenses.mjs';

test('allows a listed license, also when the checker guessed it', () => {
  assert.equal(isAllowed('MIT'), true);
  assert.equal(isAllowed('MIT*'), true);
  assert.equal(isAllowed('Apache-2.0'), true);
});

test('rejects licenses outside the list, custom and unknown ones', () => {
  assert.equal(isAllowed('GPL-3.0-only'), false);
  assert.equal(isAllowed('Custom: LICENSE'), false);
  assert.equal(isAllowed('UNKNOWN'), false);
  assert.equal(isAllowed(''), false);
});

test('passes an OR when either side is allowed, an AND only when both are', () => {
  assert.equal(isAllowed('(MIT OR GPL-3.0-or-later)'), true);
  assert.equal(isAllowed('(GPL-2.0 OR AGPL-3.0)'), false);
  assert.equal(isAllowed('(MIT AND Zlib)'), true);
  assert.equal(isAllowed('(MIT AND GPL-3.0-only)'), false);
  assert.equal(isAllowed('(Apache-2.0 AND (MIT OR GPL-2.0))'), true);
});

test('reads an exception as the license it is attached to', () => {
  assert.equal(isAllowed('Apache-2.0 WITH LLVM-exception'), true);
  assert.equal(isAllowed('GPL-2.0 WITH Classpath-exception-2.0'), false);
});

test('reads the old object and array license fields, and reports a missing one', () => {
  assert.equal(licenseOf({ license: { type: 'MIT' } }), 'MIT');
  assert.equal(
    licenseOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }),
    'MIT OR Apache-2.0',
  );
  assert.equal(licenseOf({ name: 'acme', version: '1.0.0' }), 'UNKNOWN');
});

test('scans scoped and nested packages and skips private ones', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'licenses-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const add = (dir, manifest) => {
    mkdirSync(path.join(root, 'node_modules', dir), { recursive: true });
    writeFileSync(path.join(root, 'node_modules', dir, 'package.json'), JSON.stringify(manifest));
  };
  add('acme', { name: 'acme', version: '1.0.0', license: 'MIT' });
  add('@acme/scoped', { name: '@acme/scoped', version: '2.0.0', license: 'ISC' });
  add('acme/node_modules/deep', { name: 'deep', version: '3.0.0', license: 'GPL-3.0-only' });
  add('own', { name: 'own', version: '1.0.0', private: true });

  assert.deepEqual(Object.fromEntries(scan(root)), {
    'acme@1.0.0': 'MIT',
    '@acme/scoped@2.0.0': 'ISC',
    'deep@3.0.0': 'GPL-3.0-only',
  });
});

/** Runs the check on a throwaway repository whose root tree holds `manifest`. */
const run = (t, manifest, CI = '') => {
  // the script runs only when its own path matches argv, which a symlinked tmpdir breaks
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'licenses-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'scripts'));
  const script = path.join(root, 'scripts', 'check-licenses.mjs');
  copyFileSync(new URL('./check-licenses.mjs', import.meta.url), script);
  mkdirSync(path.join(root, 'node_modules'));
  if (manifest) {
    mkdirSync(path.join(root, 'node_modules', 'acme'));
    writeFileSync(path.join(root, 'node_modules', 'acme', 'package.json'), manifest);
  }
  return spawnSync(process.execPath, [script], { env: { ...process.env, CI } });
};
const acme = license => JSON.stringify({ name: 'acme', version: '1.0.0', license });

test('exits 1 on a refused license and, in CI, on an empty tree', t => {
  assert.equal(run(t, acme('GPL-3.0-only')).status, 1);
  const empty = run(t, null, 'true');
  assert.equal(empty.status, 1);
  // the other trees are missing here, so look for the root's own line
  assert.match(String(empty.stderr), /^ {2}\.: /m);
  assert.equal(run(t, null).status, 0);
  assert.equal(run(t, acme('MIT')).status, 0);
  assert.equal(run(t, `\uFEFF${acme('MIT')}`).status, 0);
});

test('allows LGPL-3.0 to libheif-js in the backend only, never to another package', () => {
  assert.equal(isAllowedFor('backend', 'libheif-js@1.23.7', 'LGPL-3.0'), true);
  assert.equal(isAllowedFor('backend', 'libheif-js@2.0.0', 'LGPL-3.0'), true);
  assert.equal(isAllowedFor('backend', 'acme@1.0.0', 'LGPL-3.0'), false);
  assert.equal(isAllowedFor('frontend', 'libheif-js@1.23.7', 'LGPL-3.0'), false);
  assert.equal(isAllowedFor('backend', 'libheif-js@1.23.7', 'GPL-3.0-only'), false);
  assert.equal(isAllowed('LGPL-3.0'), false);
});

test('fails on a planted LGPL-3.0 package and passes libheif-js in the backend tree', t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'licenses-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'scripts'));
  const script = path.join(root, 'scripts', 'check-licenses.mjs');
  copyFileSync(new URL('./check-licenses.mjs', import.meta.url), script);
  const plant = (tree, name) => {
    const dir = path.join(root, tree, 'node_modules', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', license: 'LGPL-3.0' }),
    );
  };
  const check = () => spawnSync(process.execPath, [script], { env: { ...process.env, CI: '' } });

  plant('backend', 'libheif-js');
  assert.equal(check().status, 0);

  plant('backend', 'acme-lgpl');
  const refused = check();
  assert.equal(refused.status, 1);
  assert.match(String(refused.stderr), /backend: acme-lgpl@1\.0\.0 \(LGPL-3\.0\)/);
  assert.doesNotMatch(String(refused.stderr), /libheif-js/);
});
