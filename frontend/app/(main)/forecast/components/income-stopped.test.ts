import { describe, expect, it } from 'vitest';
import { incomeStopped, incomeStoppedText } from './income-stopped';

describe('incomeStopped', () => {
  it('divides the money by the everyday spending and rounds to whole months', () => {
    expect(incomeStopped(13000, 1850)).toEqual({ kind: 'months', months: 7 });
  });

  it('says less than a month, and more than ten years, rather than a number', () => {
    expect(incomeStopped(500, 1850)).toEqual({ kind: 'underOne' });
    expect(incomeStopped(500000, 1850)).toEqual({ kind: 'overTenYears' });
  });

  it('shows nothing without spending to divide by or without money', () => {
    expect(incomeStopped(13000, 0)).toBeNull();
    expect(incomeStopped(0, 1850)).toBeNull();
    expect(incomeStopped(-200, 1850)).toBeNull();
  });

  it('writes the figure in the reader’s language', () => {
    expect(incomeStoppedText({ kind: 'months', months: 7 }, 'en')).toBe('≈ 7 months');
    expect(incomeStoppedText({ kind: 'months', months: 1 }, 'en')).toBe('≈ 1 month');
    expect(incomeStoppedText({ kind: 'underOne' }, 'en')).toBe('< 1 month');
    expect(incomeStoppedText({ kind: 'overTenYears' }, 'en')).toBe('> 10 years');
  });
});
