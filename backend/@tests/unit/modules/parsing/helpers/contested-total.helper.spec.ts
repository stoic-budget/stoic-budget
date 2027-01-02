import { isContested } from '@/modules/parsing/helpers/contested-total.helper';

const contested = (receipt: string, total: number, agreed = true) =>
  isContested(receipt.replaceAll(' | ', '\n'), total, agreed, () => true);

describe('isContested', () => {
  it.each([
    ['a larger total below', 'Summe 50,00 | Gesamt 55,00', 50],
    ['a smaller one after a discount', 'Summe 50,00 | Rabatt -5,00 | Gesamt 45,00', 50],
    ['its figure on the next row', 'Summe 50,00 | Gesamtbetrag inkl. USt | EUR 59,50', 50],
    ['a larger one above, with nothing taken off', 'Summe 50,00 | Summe B inkl. 7% MwSt 10,00', 10],
    ['a later figure it makes with the tip', 'Summe 50,00 | Trinkgeld 5,00 | Endpreis 55,00', 50],
    ['that figure without cents', 'Summe 50,00 | Trinkgeld 5,00 | Endpreis 55', 50],
    ['that figure with its currency', 'Summe 50,00 | Trinkgeld 5,00 | Endpreis 55 €', 50],
    ['that figure in thousands', 'Toplam 5 350,00 | Bahşiş 500 | Ödenecek 5 850 TL', 5350],
    ['a tip between two taxes', 'Summe 50,00 | MwSt A 3,00 | Trinkgeld 5,00 | MwSt B 2,00 | Endpreis 55,00', 50],
    ['a reduction in brackets', 'Summe 50,00 | Aktion (5,00) | Endpreis 45,00', 50],
    ['a reduction with a long minus', 'Summe 50,00 | Aktion −5,00 | Endpreis 45,00', 50],
    ['a reduction with its currency', 'Summe 50,00 | Aktion -EUR 5,00 | Endpreis 45,00', 50],
    ['cash and change after rounding up', 'Summe 49,98 | Rundung 0,02 | Summe Bar 60,00 | Rückgeld 10,00', 60],
    ['cash and change after rounding down', 'Summe 50,02 | Rundung -0,02 | Summe Bar 60,00 | Rückgeld 10,00', 60],
    ['that figure past a number that is no money', 'Summe 50,00 | Trinkgeld 3,00 | Tisch 4 | Service 2,00 | Endpreis 55,00', 50],
    ['a tip without cents', 'Summe 50,00 | Trinkgeld 5 | Endpreis 55,00', 50],
    ['cash, a number and the change', 'Endpreis 50,00 | Summe Bar 60,00 | Beleg 12 | Rückgeld 10,00', 60],
    ['cash and change without cents', 'Endpreis 50,00 | Summe Bar 60,00 | Rückgeld 10 | MwSt 19% 7,98', 60],
    ['a tax, cash and the change', 'Total 50.00 | Sales tax 6.10 | Cash 70.00 | Change 13.90', 50],
    ['a fee, the change and cash', 'Total 50.00 | Delivery fee 4.90 | Change 15.10 | Cash 70.00', 50],
    ['the total after savings', 'Total before savings 50.00 | Savings -5.00 | Total after savings 45.00', 50],
    ['that figure under a tax and a tip', 'Summe 50,00 | MwSt 9,50 | Trinkgeld 5,00 | Endpreis 64,50', 50],
    ['a tip above a tax that is included', 'Summe 50,00 | Trinkgeld 5,00 | darin MwSt 8,00 | Endpreis 55,00', 50],
    ['a tip below such a tax', 'Summe 50,00 | darin MwSt 8,00 | Trinkgeld 5,00 | Endpreis 55,00', 50],
    ['a later figure after a reduction', 'Summe 50,00 | Korting -5,00 | Eindbedrag 45,00', 50],
    ['an earlier sum and the change below', 'Summe 50,00 | Summe Bar 60,00 | Rückgeld 10,00', 60],
    ['an earlier figure and the change below', 'Alt 50,00 | Total Kontant 60,00 | Byttepenge 10,00', 60],
    ['the change under a tax row', 'Summe 50,00 | Summe Bar 60,00 | MwSt 7,98 | Rückgeld 10,00', 60],
    ['the last row that adds up to an earlier figure', 'Alt 50,00 | VISA 50,00 | Total A 10,00 | Total B 40,00', 40],
    ['a reduction known by its sign', 'Summe 50,00 | Ihr Vorteil 5,00- | Endpreis 45,00', 50],
    ['the parts that make an earlier figure', 'Alt 50,00 | Total A moms 10,00 | Total B moms 40,00', 40],
    ['what was saved', 'Summe 50,00 | Gesamt gespart 5,00', 5],
    ['points between two totals', 'Summe 50,00 | Punkte -5,00 | Gesamt 45,00', 45],
    ['a discount before what was paid', 'Total 50.00 | Discount -5.00 | Amount paid 45.00', 50],
    ['a tax before what was paid', 'Total 50.00 | Sales tax 6.10 | Amount paid 56.10', 50],
    ['a tax and a tip before what was paid', 'Total 50.00 | Sales tax 6.10 | Tip 5.00 | Amount paid 61.10', 50],
    ['cash called a total', 'Total 50.00 | Total paid 60.00 | Change 10.00', 60],
    ['what was paid, when no row names this total', 'Subtotal 50.00 | Gift card -5.00 | Amount paid 45.00', 50],
  ])('is doubtful beside %s', (_case, receipt, total) => {
    expect(contested(receipt, total)).toBe(true);
  });

  it.each([
    ['a sum above it', 'Summe 50,00 | Trinkgeld 5,00 | Gesamt 55,00', 55],
    ['the part of a tax rate below', 'Summe 50,00 | Summe B inkl. 7% MwSt 10,00', 50],
    ['a sum and a tax below it', 'Zwischensumme 50,00 | MwSt 9,50 | Gesamt 59,50 | MwSt 19% 9,50', 59.5],
    ['cash and change', 'Summe 50,00 | Bar 60,00 | Rückgeld 10,00', 50],
    ['cash and change after rounding', 'Summe 50,02 | Rundung -0,02 | Bar 60,00 | Rückgeld 10,00', 50.02],
    ['a figure far below that only looks like change', 'Bag 10,00 | Buds 50,00 | Summe 60,00 | Danke | Bis bald | Filiale | Bon 10,00', 60],
    ['two figures that are no cash and change', 'Summe 50,00 | Beleg 5,00 | Umsatz 60,00 | Konto 5,00', 50],
    ['cash and change after a tip', 'Summe 50,00 | Trinkgeld 5,00 | Bar 60,00 | Rückgeld 5,00', 50],
    ['goods that differ by the part of a tax rate', 'Bag 10,00 | Buds 20,00 | Case 20,00 | Summe 50,00 | Summe A inkl. 19% MwSt 30,00', 50],
    ['goods at its price', 'Buds 50,00 | Bag 10,00 | Zwischensumme 60,00 | Rabatt -10,00 | Gesamt 50,00', 50],
    ['a gap that only more than a coin would close', 'Summe 50,00 | Beleg 3,00 | Gesamt 60,00 | MwSt 7,00', 60],
    ['cash called a total', 'Summe 50,00 | Summe Bar 60,00', 50],
    ['a row that repeats it', 'Summe 50,00 | Bonus 5,00- | vorher 50,00 danach 45,00', 50],
    ['a price before saving', 'Summe 50,00 | Ersparnis 5,00 | Ersparnis gesamt 55,00', 50],
    ['figures too far apart to explain each other', `Summe 50,00 | Tip 5,00 | ${'x 1,00 | '.repeat(20)}y 55,00`, 50],
    ['a tip on the card', 'Total 50.00 | Tip 10.00 | Amount charged 60.00', 50],
    ['points, also with a discount', 'Total 50.00 | Discount -2.00 | Points -5.00 | Amount paid 43.00', 50],
    ['the sums of a tax table', 'Gesamt 55,00 | Summe 46,22 8,78', 55],
  ])('is not when both readings agree, beside %s', (_case, receipt, total) => {
    expect(contested(receipt, total)).toBe(false);
  });

  it.each([
    ['a subtotal', 'Zwischensumme gesamt 50,00 | MwSt 9,50 | Gesamt 59,50', 59.5],
    ['what was saved', 'Gesamt 50,00 | Gesamt gespart 5,00', 50],
    ['a total of tax', 'Gesamt 59,50 | MwSt gesamt 9,50', 59.5],
  ])('is not beside %s, even when the words say another figure', (_case, receipt, total) => {
    expect(contested(receipt, total, false)).toBe(false);
  });

  it('is doubtful beside any other total when the readings disagree', () => {
    expect(contested('Summe 50,00 | Gesamt 55,00', 55, false)).toBe(true);
    expect(contested('Summe 50,00 | Gesamt 45,00', 50, false)).toBe(true);
    // The sum row of a tax table is none.
    expect(contested('Gesamt 55,00 | Summe 46,22 8,78', 55, false)).toBe(false);
  });

  it('leaves out a total in another currency', () => {
    expect(isContested('TOTAL EUR 50,00\nTOTAL PLN 215,00', 50, false, row => !row.includes('PLN'))).toBe(false);
  });

  it('finds nothing against a total that is not printed', () => {
    expect(contested('Summe 50,00 | Gesamt 55,00', 7)).toBe(false);
  });
});
