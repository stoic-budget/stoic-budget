import { findStatementAmounts } from '@/modules/parsing/helpers/statement-amount.helper';
import { findCardBalances } from '@/modules/parsing/helpers/statement-balances.helper';

describe("a card's printed balance is what is owed", () => {
  it.each([
    ['Closing balance £250.00 DR', -250],
    ['Closing balance -£250.00', -250],
    ['Closing balance - $250.00', -250],
    ['Closing balance ($250.00)', -250],
    ['Closing balance −250.00', -250],
    // Controls: read as before.
    ['Closing balance £250.00', -250],
    ['Closing balance -250.00', 250],
    ['Closing balance £250.00 CR', -250],
  ])('reads "%s"', (line, balance) => {
    expect(findCardBalances(line, 'dmy').end).toBe(balance);
  });
});

describe('a title that only looks like a side mark', () => {
  it.each(['45.00 Dr Smith', '45.00 Dr. Smith', '45.00 CR Holdings'])('reads "%s"', line => {
    expect(findStatementAmounts(line)).toEqual([45]);
  });

  it.each([
    ['45.00 DR', -45],
    ['45.00 Dr.', -45],
    ['45.00 DR  Electronic Payments', -45],
    ['45.00 (Dr) fee', -45],
  ])('keeps the side of "%s"', (line, amount) => {
    expect(findStatementAmounts(line)).toEqual([amount]);
  });
});
