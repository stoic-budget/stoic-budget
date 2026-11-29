import { parseExpenseText } from '../../../../src/modules/telegram/telegram-inbound.util';

describe('parseExpenseText', () => {
  it('reads "merchant amount"', () => {
    expect(parseExpenseText('coffee 4.50')).toEqual({ amount: 4.5, currency: null, merchant: 'coffee' });
  });

  it('reads "amount merchant" with a comma decimal and a currency symbol', () => {
    expect(parseExpenseText('4,50 € кофе')).toEqual({ amount: 4.5, currency: 'EUR', merchant: 'кофе' });
  });

  it('reads a currency code after the amount and a multi-word merchant', () => {
    expect(parseExpenseText('lunch at Lido 12.30 EUR')).toEqual({
      amount: 12.3,
      currency: 'EUR',
      merchant: 'lunch at Lido',
    });
  });

  it('reads a glued local currency', () => {
    expect(parseExpenseText('такси 1500тг')).toEqual({ amount: 1500, currency: 'KZT', merchant: 'такси' });
  });

  it('leaves the merchant empty when only an amount was sent', () => {
    expect(parseExpenseText('25')).toEqual({ amount: 25, currency: null, merchant: '' });
  });

  it('refuses commands, text without a number and zero amounts', () => {
    expect(parseExpenseText('/report')).toBeNull();
    expect(parseExpenseText('hello there')).toBeNull();
    expect(parseExpenseText('coffee 0')).toBeNull();
  });

  it('does not mistake a date for an amount when a proper amount follows', () => {
    expect(parseExpenseText('parking 12.50')).toEqual({ amount: 12.5, currency: null, merchant: 'parking' });
  });

  it('strips separators around the merchant', () => {
    expect(parseExpenseText('— coffee: 4.50')).toEqual({ amount: 4.5, currency: null, merchant: 'coffee' });
  });

  it('stays linear on a long run of separators inside the merchant', () => {
    const text = `coffee${' -'.repeat(50_000)}x 4.50`;
    const startedAt = Date.now();
    expect(parseExpenseText(text)?.amount).toBe(4.5);
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });

  // Lines parsed correctly before #1138: they must keep their reading.
  it.each([
    ['coffee 4.50', 4.5, null, 'coffee'],
    ['4,50 € кофе', 4.5, 'EUR', 'кофе'],
    ['lunch at Lido 12.30 EUR', 12.3, 'EUR', 'lunch at Lido'],
    ['такси 1500тг', 1500, 'KZT', 'такси'],
    ['25', 25, null, ''],
    ['$5 coffee', 5, 'USD', 'coffee'],
    ['coffee 4.5€', 4.5, 'EUR', 'coffee'],
    ['ACME Store 120 грн', 120, 'UAH', 'ACME Store'],
    ['rent 1500', 1500, null, 'rent'],
    ['7up', 7, null, 'up'],
  ])('keeps reading %j as before', (text, amount, currency, merchant) => {
    expect(parseExpenseText(text)).toEqual({ amount, currency, merchant });
  });

  it.each(['rent 1,500', 'rent 1.500'])('still refuses the ambiguous thousand %j', (text) => {
    expect(parseExpenseText(text)).toBeNull();
  });

  // #1138: space-grouped thousands, and a number in the name losing to the price.
  it.each([
    ['rent 1 500', 1500, null, 'rent'],
    ['rent 1\u00a0500', 1500, null, 'rent'],
    ['laptop 1 299,99 EUR', 1299.99, 'EUR', 'laptop'],
    ['ACME Phone 15 case 20', 20, null, 'ACME Phone 15 case'],
    ['pizza 2 for 18.90', 18.9, null, 'pizza 2 for'],
    ['7up 2.50', 2.5, null, '7up'],
    ['ACME Phone 15 case 20 EUR', 20, 'EUR', 'ACME Phone 15 case'],
    ['€20 ACME Phone 15 case', 20, 'EUR', 'ACME Phone 15 case'],
    ['2 coffees 4.50 EUR at Lido 3', 4.5, 'EUR', '2 coffees at Lido 3'],
  ])('reads %j as the price', (text, amount, currency, merchant) => {
    expect(parseExpenseText(text)).toEqual({ amount, currency, merchant });
  });
});
