import { startsWithPaddedTableDate, isTableDateText } from '@/modules/parsing/helpers/table-date-cell.helper';

describe('isTableDateText', () => {
  it('takes a padded date anywhere in the cell, as before', () => {
    expect(isTableDateText('05.11.2025')).toBe(true);
    expect(isTableDateText('05.11.2025 14:05:00')).toBe(true);
    expect(isTableDateText('от 01.10.2025 за ноябрь')).toBe(true);
  });

  it('takes a date without leading zeros only as the whole cell', () => {
    expect(isTableDateText('5.11.2025')).toBe(true);
    expect(isTableDateText(' 6.1.2025 14:05:00 ')).toBe(true);
    expect(isTableDateText('6.1.2025 9:05')).toBe(true);
    expect(isTableDateText('от 1.10.2025 за ноябрь')).toBe(false);
    expect(isTableDateText('v2.1.2025')).toBe(false);
  });

  it('leaves amounts and plain text alone', () => {
    expect(isTableDateText('1 250,50')).toBe(false);
    expect(isTableDateText('1.250.000,00')).toBe(false);
    expect(isTableDateText('ACME Store - Wireless Buds')).toBe(false);
  });

  it('takes a padded date outside the date column only at the start of the cell', () => {
    expect(startsWithPaddedTableDate('01.10.2025')).toBe(true);
    expect(startsWithPaddedTableDate(' 01.10.2025 14:05:00')).toBe(true);
    expect(startsWithPaddedTableDate('от 01.10.2025')).toBe(false);
    expect(startsWithPaddedTableDate('1.10.2025')).toBe(false);
  });
});
