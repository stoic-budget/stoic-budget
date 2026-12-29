import { describe, expect, it } from 'vitest';
import { plural } from '@/app/lib/plural';
import page from '../page.content';
import incomeStopped from './ForecastIncomeStopped.content';

type Forms = { translation: Record<string, string> };

const say = (locale: string, count: number, one: Forms, few: Forms, many: Forms, two?: Forms) =>
  plural(locale, count, {
    one: one.translation[locale],
    two: two?.translation[locale],
    few: few.translation[locale],
    many: many.translation[locale],
  });

const { everydayNoteOne, everydayNoteTwo, everydayNoteFew, everydayNoteMany } = page.content;
const { caveatShortHistoryOne, caveatShortHistoryFew, caveatShortHistoryMany } = page.content;
const { noteOne, noteTwo, noteFew, noteMany } = incomeStopped.content;

const everyday = (locale: string, count: number) =>
  say(locale, count, everydayNoteOne, everydayNoteFew, everydayNoteMany, everydayNoteTwo);
const shortHistory = (locale: string, count: number) =>
  say(locale, count, caveatShortHistoryOne, caveatShortHistoryFew, caveatShortHistoryMany);
const lastMonths = (locale: string, count: number) =>
  say(locale, count, noteOne, noteFew, noteMany, noteTwo);

describe('the months the forecast averages over (#1815)', () => {
  it('never says "the last 1 months" in English', () => {
    expect(everyday('en', 1)).toBe(
      'Plus ≈{{amount}} a month of everyday spending, from the last month',
    );
    expect(everyday('en', 2)).toBe(
      'Plus ≈{{amount}} a month of everyday spending, from the last 2 months',
    );
    expect(lastMonths('en', 1)).toContain('(last month)');
    expect(lastMonths('en', 3)).toContain('(last 3 months)');
  });

  it('lets the verb agree with one month of data', () => {
    expect(shortHistory('en', 1)).toBe(
      'Only 1 of the last 3 months has data, so the averages are rough.',
    );
    expect(shortHistory('en', 2)).toBe(
      'Only 2 of the last 3 months have data, so the averages are rough.',
    );
  });

  it('says one month in the singular in Ukrainian too', () => {
    expect(everyday('uk', 1)).toContain('за останній місяць');
    expect(everyday('uk', 2)).toContain('за останні 2 міс');
  });

  it('takes the Croatian form of 1, 2 and 5 months', () => {
    expect([1, 2, 5].map(count => everyday('hr', count))).toEqual([
      'Plus ≈{{amount}} mjesečno svakodnevne potrošnje, prema zadnjem mjesecu',
      'Plus ≈{{amount}} mjesečno svakodnevne potrošnje, prema zadnja 2 mjeseca',
      'Plus ≈{{amount}} mjesečno svakodnevne potrošnje, prema zadnjih 5 mjeseci',
    ]);
  });

  // 2 is a dual in Slovenian and Upper Sorbian, apart from 3 and 4; the history has 1 to 3 months.
  it('takes the Slovenian form of 1, 2 and 3 months', () => {
    expect([1, 2, 3].map(count => everyday('sl', count))).toEqual([
      'Plus ≈{{amount}} na mesec za vsakdanje stroške glede na zadnji mesec',
      'Plus ≈{{amount}} na mesec za vsakdanje stroške glede na zadnja 2 meseca',
      'Plus ≈{{amount}} na mesec za vsakdanje stroške glede na zadnje 3 mesece',
    ]);
    expect([1, 2, 3].map(count => lastMonths('sl', count).match(/\(.*?\)/)?.[0])).toEqual([
      '(zadnji mesec)',
      '(zadnja 2 mes.)',
      '(zadnje 3 mes.)',
    ]);
  });

  it('takes the Upper Sorbian form of 1, 2 and 3 months', () => {
    expect([1, 2, 3].map(count => everyday('hsb', count))).toEqual([
      'Plus ≈{{amount}} wob měsac za wšědne wudawki po zańdźenym měsacu',
      'Plus ≈{{amount}} wob měsac za wšědne wudawki po zańdźenymaj 2 měsacomaj',
      'Plus ≈{{amount}} wob měsac za wšědne wudawki po zańdźenych 3 měsacach',
    ]);
    expect([1, 2, 3].map(count => lastMonths('hsb', count).match(/\(.*?\)/)?.[0])).toEqual([
      '(posledni měsac)',
      '(poslednjej 2 měs.)',
      '(poslednje 3 měs.)',
    ]);
  });

  it('keeps the amount in every form of every language', () => {
    for (const forms of [
      everydayNoteOne,
      everydayNoteTwo,
      everydayNoteFew,
      everydayNoteMany,
      noteOne,
      noteTwo,
      noteFew,
      noteMany,
    ]) {
      for (const [locale, text] of Object.entries(forms.translation)) {
        expect({ locale, text }).toEqual({ locale, text: expect.stringContaining('{{amount}}') });
      }
    }
  });
});
