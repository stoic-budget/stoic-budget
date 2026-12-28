import { describe, expect, it } from 'vitest';
import { plural } from '@/app/lib/plural';
import content from './rules.content';

const { matchedOne, matchedFew, matchedMany } = content.content.page;

type Locale = keyof typeof matchedOne.translation;

const matched = (locale: Locale, count: number) =>
  plural(locale, count, {
    one: matchedOne.translation[locale],
    few: matchedFew.translation[locale],
    many: matchedMany.translation[locale],
  });

describe('how often a rule matched (#1815)', () => {
  it('agrees with the count in English', () => {
    expect([1, 2, 5].map(count => matched('en', count))).toEqual([
      'Matched 1 time',
      'Matched 2 times',
      'Matched 5 times',
    ]);
  });

  it('takes the Russian form of each count', () => {
    expect([1, 2, 5, 21].map(count => matched('ru', count))).toEqual([
      'Сработало 1 раз',
      'Сработало 2 раза',
      'Сработало 5 раз',
      'Сработало 21 раз',
    ]);
  });

  it('writes the count into every form of every language', () => {
    for (const forms of [matchedOne, matchedFew, matchedMany]) {
      for (const [locale, text] of Object.entries(forms.translation)) {
        expect({ locale, text }).toEqual({ locale, text: expect.stringContaining('{{count}}') });
      }
    }
  });
});
