import {
  DEFAULT_RECEIPT_SYMBOL_TO_CURRENCY,
  extractCurrency,
} from '@/common/utils/receipt-amount.util';
import { currencyInText } from '@/modules/parsing/services/receipt-currencies';
import {
  type CurrencyInfo,
  UniversalAmountParser,
} from '@/modules/parsing/services/universal-amount-parser.service';

describe('receipt currency from the text', () => {
  const parser = new UniversalAmountParser();
  // The parser's own table, as `detectCurrencyFromContext` passes it.
  const currencies = (parser as unknown as { currencies: ReadonlyMap<string, CurrencyInfo> })
    .currencies;
  const guess = (text: string) => extractCurrency(text, parser, DEFAULT_RECEIPT_SYMBOL_TO_CURRENCY);

  it.each([
    ['Thanks! Try our new app.\nTotal 12.00'],
    ['Blue pen 2.00\nTotal 2.00'],
    ['Sar Café\nTotal 4.00'],
    ['Cop Shop\nTotal 4.00'],
    ['2 Pen 3.00\nTotal 3.00'],
    ['Order 4521 Try our app\nTotal 9.00'],
  ])('reads no currency from an ordinary word: %s', text => {
    expect(guess(text)).toBeUndefined();
  });

  it.each([
    ['Total 12.00 EUR', 'EUR'],
    ['Total 12.00\nCurrency: EUR', 'EUR'],
    ['Total 12.00 eur', 'EUR'],
    ['Total 12.00\nCurrency: eur', 'EUR'],
    ['Total 90,000.00KZT', 'KZT'],
    ['TRY 120.00', 'TRY'],
  ])('reads a code written as a code: %s', (text, currency) => {
    expect(guess(text)).toBe(currency);
  });

  it('keeps a long e-mail quick to read', () => {
    const started = Date.now();
    guess(`${'thanks for your order and see you again '.repeat(32000)}Total 12.00`);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it.each([
    ['Összesen 1 500 Ft', 'HUF'],
    ['Ft. Lauderdale', null],
    ['Mr. Br', null],
    ['Try our new app', null],
  ])('finds a symbol only next to a figure, a code only as a code: %s', (text, currency) => {
    expect(currencyInText(text, currencies)).toBe(currency);
  });
});
