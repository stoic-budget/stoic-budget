import { BaseParser } from '@/modules/parsing/parsers/base.parser';
import { findStatementAmounts } from '@/modules/parsing/helpers/statement-amount.helper';
import { findStatementBalances } from '@/modules/parsing/helpers/statement-metadata.helper';

class TestParser extends BaseParser {
  async canParse() {
    return true;
  }

  async parse() {
    throw new Error('not implemented');
  }
}

describe('a balance after its label', () => {
  const read = (line: string, label: string) => new TestParser()['extractBalance'](line, label);

  it.each([
    ['Opening Balance: 5000.00', 'Opening Balance', 5000],
    ['Closing Balance 12500.00', 'Closing Balance', 12500],
    ['Остаток на начало: 1234567,89', 'Остаток на начало', 1234567.89],
    ['Остаток на начало 01.01.2024: 500,00', 'Остаток на начало', 500],
    // Controls.
    ['Остаток на начало: 1 234 567,89', 'Остаток на начало', 1234567.89],
    ['Opening Balance: -45.90', 'Opening Balance', -45.9],
    ['Opening Balance: $1,234.56', 'Opening Balance', null],
  ])('reads "%s"', (line, label, balance) => {
    expect(read(line, label)).toBe(balance);
  });
});

describe('the sign of an amount in a line of text', () => {
  it.each([
    ['-£250.00', -250],
    ['- $250.00', -250],
    ['($100.00)', -100],
    ['(100.00)', -100],
    ['−100.00', -100],
    ['£250.00 DR', -250],
    // Controls.
    ['£250.00 CR', 250],
    ['$250.00', 250],
    ['-250.00', -250],
    ['100.00 (+)', 100],
    ['12.50-ACME', 12.5],
    ['Total - 40.00', 40],
    ['250.00 Drive', 250],
  ])('reads "%s"', (line, amount) => {
    expect(findStatementAmounts(line)).toEqual([amount]);
  });

  it('keeps an overdrawn closing balance below zero', () => {
    expect(findStatementBalances('Closing balance -£100.00', 'dmy').end).toBe(-100);
  });
});
