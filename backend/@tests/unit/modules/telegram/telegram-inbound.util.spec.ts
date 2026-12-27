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

  it.each([
    ['кофе 250р', 250],
    ['кофе 250 р', 250],
    ['кофе 300 р.', 300],
    ['кофе 1 250 р', 1250],
  ])('keeps the rouble\'s "р" out of the merchant and the currency to the workspace: %s (#1642)', (line, amount) => {
    expect(parseExpenseText(line)).toEqual({ amount, currency: null, merchant: 'кофе' });
  });

  it.each(['квитки на 2026 р. 500', 'обед 2 р 250', '2 кофе 250р'])(
    'still refuses a line whose "р" leaves two bare numbers: %s',
    line => {
      expect(parseExpenseText(line)).toBe('expense_text_ambiguous');
    },
  );

  it('keeps a Ukrainian year beside a priced amount in the merchant', () => {
    expect(parseExpenseText('квитки на 2026 р. 500 грн')).toEqual({
      amount: 500,
      currency: 'UAH',
      merchant: 'квитки на 2026 р.',
    });
  });

  it('reads no "р" before the amount or inside a word', () => {
    expect(parseExpenseText('р 250')).toEqual({ amount: 250, currency: null, merchant: 'р' });
    expect(parseExpenseText('кофе 250 р-н')).toEqual({ amount: 250, currency: null, merchant: 'кофе р-н' });
  });

  it.each([
    ['кофе 12 ₪', 12, 'ILS'],
    ['кофе ₪12', 12, 'ILS'],
    ['кофе 12 ש"ח', 12, 'ILS'],
    ['кофе 20 zł', 20, 'PLN'],
    ['кофе 300 руб.', 300, 'RUB'],
  ])('reads every currency spelling the app knows, the sign kept out of the merchant: %s (#1636)', (line, amount, currency) => {
    expect(parseExpenseText(line)).toEqual({ amount, currency, merchant: 'кофе' });
  });

  it('takes a word that is only a property name of the alias list as the merchant', () => {
    expect(parseExpenseText('lunch 12 constructor')).toEqual({
      amount: 12,
      currency: null,
      merchant: 'lunch constructor',
    });
  });

  it('still takes a word ending in a full stop that is not a currency as the merchant', () => {
    expect(parseExpenseText('кофе 300 ул.')).toEqual({ amount: 300, currency: null, merchant: 'кофе ул.' });
  });

  it('reads the old rouble code RUR as roubles (#1600)', () => {
    expect(parseExpenseText('кофе 350 RUR')).toEqual({ amount: 350, currency: 'RUB', merchant: 'кофе' });
  });

  it.each([
    ['кофе 10к', 10000, null, 'кофе'],
    ['rent 1.5k', 1500, null, 'rent'],
    ['rent 1.1k', 1100, null, 'rent'],
    ['кофе 10К', 10000, null, 'кофе'],
    ['аренда 30к ₸', 30000, 'KZT', 'аренда'],
    ['аренда 30к₸', 30000, 'KZT', 'аренда'],
    ['10k taxi', 10000, null, 'taxi'],
    ['такси 10к.', 10000, null, 'такси'],
    ['такси 10к. завтра', 10000, null, 'такси завтра'],
  ])('reads a glued "к" or "k" as thousands: %s (#1679)', (line, amount, currency, merchant) => {
    expect(parseExpenseText(line)).toEqual({ amount, currency, merchant });
  });

  it.each([
    ['кофе 10кг', 10, 'кофе кг'],
    ['товар 10к-во', 10, 'товар к-во'],
    ['модель x10k', 10, 'модель x k'],
    ['сайт 10k.com', 10, 'сайт k.com'],
  ])('reads no thousands in a longer word, a quantity or a model code: %s', (line, amount, merchant) => {
    expect(parseExpenseText(line)).toEqual({ amount, currency: null, merchant });
  });

  it.each([
    'билеты 2 10к',
    'iPhone 15 100к',
    'билеты 1 500к',
    'iPhone 15 100к ₸',
    'аренда 1 500к ₸',
    'такси 10к на 2 человек',
    'аренда 2к квартира 30000',
  ])('asks rather than guess between a "к" figure and another number: %s', line => {
    expect(parseExpenseText(line)).toBe('expense_text_ambiguous');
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
    expect(parseExpenseText(text)).toMatchObject({ amount: 4.5 });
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

  it.each([
    ['rent 1,200.50', 1200.5, null, 'rent'],
    ['аренда 1.234,56', 1234.56, null, 'аренда'],
    ['laptop 1,299.99 EUR', 1299.99, 'EUR', 'laptop'],
    ['car 12,345,678', 12345678, null, 'car'],
    ['car 12.345.678', 12345678, null, 'car'],
  ])('reads %j, grouped by a mark that only one reading allows', (text, amount, currency, merchant) => {
    expect(parseExpenseText(text)).toEqual({ amount, currency, merchant });
  });

  it.each(['rent 1,2,3', 'rent 1,200,50', 'rent 1.200.5', 'wifi 192.168.100.200', 'rent 0,001,000'])('refuses a figure no grouping reads: %j', (text) => {
    expect(parseExpenseText(text)).toBeNull();
  });

  it('asks for the currency when a grouped figure stands beside another number', () => {
    expect(parseExpenseText('rent 1,200.50 3')).toBe('expense_text_ambiguous');
  });

  it.each(['rent 1,500', 'rent 1.500'])('still refuses the ambiguous thousand %j', (text) => {
    expect(parseExpenseText(text)).toBeNull();
  });

  // #1138: space-grouped thousands; a number that may not be the price is never booked.
  const AMBIGUOUS = 'expense_text_ambiguous';
  it.each([
    ['rent 1 500', 1500, null, 'rent'],
    ['rent 1\u00a0500', 1500, null, 'rent'],
    ['rent 1\u202f500', 1500, null, 'rent'],
    ['laptop 1 299,99 EUR', 1299.99, 'EUR', 'laptop'],
    ['7up 2.50', 2.5, null, '7up'],
    ['ACME Phone 15 case 20 EUR', 20, 'EUR', 'ACME Phone 15 case'],
    ['€20 ACME Phone 15 case', 20, 'EUR', 'ACME Phone 15 case'],
    ['2 coffees 4.50 EUR at Lido 3', 4.5, 'EUR', '2 coffees at Lido 3'],
    ['кофе 450 тг 2 шт', 450, 'KZT', 'кофе 2 шт'],
    ['lunch 12 EUR 3 people', 12, 'EUR', 'lunch 3 people'],
    ['coffee 4.50 € 2 cups', 4.5, 'EUR', 'coffee 2 cups'],
    ['taxi 12 at 18:30', 12, null, 'taxi at 18:30'],
    ['taxi 12 on 05.11', 12, null, 'taxi on 05.11'],
    ['topup 500 to +7 701 123 45 67', 500, null, 'topup to +7 701 123 45 67'],
    ['taxi +7 701 123 45 67 1500', 1500, null, 'taxi +7 701 123 45 67'],
    ['topup +7 701 123 45 67 500 тг', 500, 'KZT', 'topup +7 701 123 45 67'],
    ['phone +1 555 0100 20 EUR', 20, 'EUR', 'phone +1 555 0100'],
    ['topup +77011234567 500', 500, null, 'topup +77011234567'],
    ['topup +7 701 123 45 67 15000', 15000, null, 'topup +7 701 123 45 67'],
    ['24/7 gym 30', 30, null, '24/7 gym'],
    ['shoes 50% off 40', 40, null, 'shoes 50% off'],
    ['rent 1 500 on 05.11', 1500, null, 'rent on 05.11'],
    ['coffee 12.10', 12.1, null, 'coffee'],
    // The examples the ambiguity reply gives.
    ['pizza 2 for 18.90 EUR', 18.9, 'EUR', 'pizza 2 for'],
    ['кофе 2 шт 900 тг', 900, 'KZT', 'кофе 2 шт'],
    // A lone grouped sequence reads as one amount: "rent 1 500" and these look the same.
    ['ACME Phone 15 999 EUR', 15999, 'EUR', 'ACME Phone'],
    ['Room 101 250', 101250, null, 'Room'],
    ['ACME Pixel 8 799', 8799, null, 'ACME Pixel'],
  ])('reads %j as the price', (text, amount, currency, merchant) => {
    expect(parseExpenseText(text)).toEqual({ amount, currency, merchant });
  });

  it.each([
    'ACME Phone 15 case 20',
    'pizza 2 for 18.90',
    'apples 4.50 2 kg',
    'coffee 5 card 4242',
    'coffee 5 0',
    'Room 101 250 2',
    'coffee 4.50 EUR tip 1 EUR',
    '€5 coffee €3',
  ])('asks for the currency next to the price in %j', (text) => {
    expect(parseExpenseText(text)).toBe(AMBIGUOUS);
  });

  it('refuses an amount past 13 integer digits', () => {
    expect(parseExpenseText('ACME 12 345 678 901 234')).toBeNull();
    expect(parseExpenseText('ACME 1 234 567 890 123 EUR')).toEqual({
      amount: 1234567890123,
      currency: 'EUR',
      merchant: 'ACME',
    });
  });
});
