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

  it.each([
    ['Total 12 eur', 'EUR'],
    ['Total 12 Eur', 'EUR'],
    ['Total: usd 45.00', 'USD'],
    ['eur 12.00', 'EUR'],
    ['amount in eur: 12.00', 'EUR'],
    ['Total 1500 kzt', 'KZT'],
    ['500 jpy', 'JPY'],
    ['Total 12.00 eur', 'EUR'],
  ])('reads a code in any case beside a figure: %s', (text, currency) => {
    expect(guess(text)).toBe(currency);
    expect(parser.detectCurrencyFromContext(text)).toBe(currency);
  });

  it.each([
    ['Ron 2 x 4.00\nTotal 8.00'],
    ['Php 8 hosting\nTotal 5.00'],
  ])('reads no currency from an ordinary word beside a figure: %s', text => {
    expect(guess(text)).toBeUndefined();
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
