import { isTableDateText, paddedDateOutside } from '@/modules/parsing/helpers/table-date-cell.helper';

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

  it('finds a padded date anywhere in a cell, outside the skipped columns', () => {
    expect(paddedDateOutside(['', 'DOC-2 05.11.2025', 'ACME Cafe'], [2])).toBe('DOC-2 05.11.2025');
    expect(paddedDateOutside(['', 'DOC-2', 'от 01.10.2025 за ноябрь'], [2])).toBeUndefined();
    expect(paddedDateOutside(['', '1.10.2025'], [])).toBeUndefined();
  });

  it('reads the skipped columns when the row has money of its own', () => {
    const fee = ['', 'Комиссия 04.11.2025', '15,00', ''];
    expect(paddedDateOutside(fee, [1])).toBeUndefined();
    expect(paddedDateOutside(fee, [1], [2, 3])).toBe('Комиссия 04.11.2025');
    expect(paddedDateOutside(['', 'от 01.10.2025', '', ''], [1], [2, 3])).toBeUndefined();
    for (const notMoney of ['0,00', 'стр. 2', '№ 15', ',00']) {
      expect(paddedDateOutside(['', 'от 01.10.2025', notMoney, ''], [1], [2, 3])).toBeUndefined();
    }
  });
});
