import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { isAllowed, licenseOf, scan } from './check-licenses.mjs';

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
