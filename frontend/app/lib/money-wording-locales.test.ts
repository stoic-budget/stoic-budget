import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../intlayer.config';

// The wording of the unknown-total tails (no rate, mixed price units, hand-typed rows) is in every
// locale the app ships, with the placeholder its caller fills. A new key of that family goes in
// this list; the file is read as text so a missing locale cannot hide behind a fallback.
const FILES = {
  accounting: 'app/lib/api-errors/accounting.content.ts',
  header: 'app/(main)/dashboard/components/dashboardHeader.content.ts',
  spenders: 'app/(main)/statements/translations/top-spenders/empty-translations.ts',
} as const;

const KEYS: Array<{ file: keyof typeof FILES; key: string; placeholder?: string }> = [
  { file: 'accounting', key: 'CREDIT_NOTE_MIXED_PRICING' },
  { file: 'header', key: 'setRateForDay', placeholder: '{{day}}' },
  { file: 'spenders', key: 'manualRows' },
  // Already in place: kept here so a later edit cannot drop a locale.
  { file: 'header', key: 'missingRatesAction' },
  { file: 'header', key: 'notCountedRates', placeholder: '{{currencies}}' },
];

const LOCALES = (config.internationalization?.locales ?? []).map(String);

const entriesOf = (file: string, key: string): Map<string, string> => {
  const source = readFileSync(path.join(process.cwd(), file), 'utf8');
  const start = source.search(new RegExp(`^\\s*${key}: t\\(\\{`, 'm'));
  const body = source.slice(start, source.indexOf('}),', start));
  return new Map(
    [...body.matchAll(/^\s+(\w+): ('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`),/gm)].map(
      match => [match[1], match[2].slice(1, -1)] as const,
    ),
  );
};

describe('wording of the unknown-total tails', () => {
  it('knows the locale list it checks against', () => {
    expect(LOCALES).toHaveLength(35);
    expect(LOCALES).not.toContain('ar');
  });

  for (const { file, key, placeholder } of KEYS) {
    it(`${key} has a text in every locale`, () => {
      const entries = entriesOf(FILES[file], key);
      expect(LOCALES.filter(locale => !entries.get(locale)?.trim())).toEqual([]);
      expect([...entries.keys()].filter(locale => !LOCALES.includes(locale))).toEqual([]);
      if (placeholder) {
        expect(LOCALES.filter(locale => !entries.get(locale)?.includes(placeholder))).toEqual([]);
      }
    });
  }
});
