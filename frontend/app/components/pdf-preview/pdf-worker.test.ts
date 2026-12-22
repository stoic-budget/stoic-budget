// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

/** The pdfjs-dist a file gets: its package.json, as Node resolves it from there. */
const versionFrom = (file: string) => {
  const manifest = createRequire(file).resolve('pdfjs-dist/package.json');
  return (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version;
};

describe('the bundled pdf.js worker', () => {
  it('is the version react-pdf runs', () => {
    // pdf-worker.ts takes the worker from the app's pdfjs-dist, react-pdf the API from its own
    // pin: with two versions every page of every PDF stays blank. Raise them together.
    const app = createRequire(import.meta.url);
    expect(versionFrom(import.meta.url)).toBe(versionFrom(app.resolve('react-pdf')));
  });
});
