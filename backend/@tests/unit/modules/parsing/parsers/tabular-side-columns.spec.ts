import { BaseTabularParser } from '@/modules/parsing/parsers/base-tabular.parser';

class TestTabularParser extends BaseTabularParser {
  async canParse() {
    return true;
  }

  async parse() {
    throw new Error('not implemented');
  }
}

describe('a column that only mentions credit or debit', () => {
  const mapping = (header: string) =>
    new TestTabularParser()['mapColumns'](['Date', 'Description', 'Amount', header]);

  it.each(['Credit Limit', 'Available Credit', 'Debit Card', 'Daily debit limit'])(
    'is no side column: %s',
    header => {
      expect(mapping(header)).not.toHaveProperty('debit');
      expect(mapping(header)).not.toHaveProperty('credit');
    },
  );

  it.each([
    ['Debit', 'debit'],
    ['CHARGES', 'debit'],
    ['CREDITS', 'credit'],
    ['Credit Amount', 'credit'],
  ])('leaves %s a side column', (header, side) => {
    expect(mapping(header)).toMatchObject({ [side]: 3 });
  });
});
