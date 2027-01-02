import { settledList } from '@/modules/parsing/helpers/settled-receipt-list.helper';
import type { ReceiptLines } from '@/modules/parsing/receipt-lines/receipt-lines';

const currencyIn = (text: string) => /EUR|USD|PLN|JPY|KRW|KZT|KWD|IDR/.exec(text)?.[0];
const list = (total: number | null, outcome: ReceiptLines['outcome'] = 'checked'): ReceiptLines => ({
  outcome,
  total,
  items: [{ name: 'Wireless Buds', amount: total ?? 40 }],
});
const settle = (lines: ReceiptLines, text: string, amount?: number, currency?: string) =>
  settledList(lines, text, amount === undefined ? undefined : { amount, currency }, currencyIn);
const goods = (amount: number) => [{ description: 'Wireless Buds', amount }];

describe('settledList', () => {
  it('has nothing to settle without a list', () => {
    expect(settledList(undefined, 'TOTAL 50.00', { amount: 50 }, currencyIn)).toBeUndefined();
  });

  it('takes the total both readings agree on, or the one the goods add up to', () => {
    const text = 'Wireless Buds 57.00\nTOTAL USD 57.00';
    expect(settle(list(57, 'draft'), text, 57)).toEqual({ total: 57, currency: 'USD', items: goods(57) });
    expect(settle(list(57), text, 9.5)).toEqual({ total: 57, currency: 'USD', items: goods(57) });
  });

  it.each([
    ['another total in the words', list(57, 'draft'), 9.5],
    ['none in the words', list(57, 'draft'), undefined],
    ['none beside the list', { ...list(null, 'draft'), items: [{ name: 'Wireless Buds', amount: 57 }] }, 9.5],
  ])('keeps the lines without a total when they do not add up, with %s', (_case, lines, words) => {
    const settled = settle(lines, 'Wireless Buds 57.00\nTOTAL USD 57.00', words);
    expect(settled?.total).toBeUndefined();
    expect(settled?.items).toEqual(goods(57));
  });

  it.each([
    // [printed, currency, list, words, total, line]
    ['5,000', 'JPY', 5, 5000, 5000, 5000],
    ['5,000', 'KZT', 5, 5000, 5000, 5000],
    ['3.600', 'KWD', 3600, 3.6, 3.6, 3.6],
    // Each line may have lost its own thousands.
    ['7 209', 'KZT', 209, 7209, 7209, undefined],
    ['1 209,50', 'PLN', 209.5, 1209.5, 1209.5, undefined],
    // Nothing says which reading is right.
    ['29,750', 'KRW', 29.75, 750, undefined, undefined],
    ['29,750', 'KRW', 29.75, undefined, undefined, undefined],
    ['3.600', 'KWD', 3600, undefined, undefined, undefined],
    ['3.600', 'KWD', 3600, 9.5, undefined, undefined],
    ['5,000', '', 5, 5000, undefined, undefined],
    // Both readings take it for cents.
    ['45.500', 'IDR', 45.5, 45.5, undefined, undefined],
    ['1.250', 'KWD', 1.25, 1.25, 1.25, 1.25],
  ])('reads %s %s, taken for %s in the list and %s in the words', (printed, currency, inList, words, total, line) => {
    const text = `Wireless Buds ${printed}\nTOTAL ${currency} ${printed}`;
    expect(settle(list(inList), text, words)).toEqual({
      ...(total === undefined ? {} : { total }),
      currency: currency || undefined,
      items: line === undefined ? [] : goods(line),
    });
  });

  it('resizes no lines that do not add up: each may be read at its own size', () => {
    expect(settle(list(5, 'draft'), 'TOTAL JPY 5,000', 5000)).toMatchObject({ total: 5000, items: [] });
  });

  it('stores no total in thousands that the figures below speak against', () => {
    const text = 'Wireless Buds 5 350\nTOTAL KZT 5 350\nTip 500\nYou pay 5 850';
    expect(settle(list(350), text, 5350, 'KZT')).toEqual({ currency: 'KZT', items: [] });
    expect(settle(list(350), 'Wireless Buds 5 350\nTOTAL KZT 5 350', 5350, 'KZT')?.total).toBe(5350);
  });

  it('keeps the printed total when a card was charged a tip on top of it', () => {
    const text = 'TOTAL USD 50.00\nTip 10.00\nAmount charged USD 60.00';
    expect(settle(list(50), text, 60, 'USD')?.total).toBe(50);
    // A larger figure that is no total says nothing.
    expect(settle(list(50), 'TOTAL USD 50.00\nCash 60.00', 60, 'USD')?.total).toBe(50);
  });

  it.each([
    ['EUR', 'TOTAL EUR 50,00\nTOTAL PLN 215,00'],
    [undefined, 'TOTAL 50,00\nTOTAL PLN 215,00\nRATE EUR 4,30'],
    ['PLN', 'TOTAL 50,00\nCARD PLN 50,00'],
  ])('stores a total in %s, or none when its currency is not plain', (currency, text) => {
    const settled = settle(list(50), text, 215, 'PLN');
    expect(settled?.total).toBe(currency && 50);
    if (currency) expect(settled?.currency).toBe(currency);
    expect(settled?.items).toEqual(goods(50));
  });
});
