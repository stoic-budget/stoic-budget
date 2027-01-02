import { isContested } from '@/modules/parsing/helpers/contested-total.helper';

const contested = (receipt: string, total: number, agreed = true) =>
  isContested(receipt.replaceAll(' | ', '\n'), total, agreed, () => true);

describe('isContested', () => {
  it.each([
    ['a larger total below', 'Summe 50,00 | Gesamt 55,00', 50],
    ['a smaller one after a discount', 'Summe 50,00 | Rabatt -5,00 | Gesamt 45,00', 50],
    ['its figure on the next row', 'Summe 50,00 | Gesamtbetrag inkl. USt | EUR 59,50', 50],
    ['a larger one above, with nothing taken off', 'Summe 50,00 | Summe B inkl. 7% MwSt 10,00', 10],
    ['points between two totals', 'Summe 50,00 | Punkte -5,00 | Gesamt 45,00', 45],
    ['a discount before what was paid', 'Total 50.00 | Discount -5.00 | Amount paid 45.00', 50],
    ['cash called a total', 'Total 50.00 | Total paid 60.00 | Change 10.00', 60],
    ['what was paid, when no row names this total', 'Subtotal 50.00 | Gift card -5.00 | Amount paid 45.00', 50],
  ])('is doubtful beside %s', (_case, receipt, total) => {
    expect(contested(receipt, total)).toBe(true);
  });

  it.each([
    ['a sum above it', 'Summe 50,00 | Trinkgeld 5,00 | Gesamt 55,00', 55],
    ['the part of a tax rate below', 'Summe 50,00 | Summe B inkl. 7% MwSt 10,00', 50],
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
  });

  it('leaves out a total in another currency', () => {
    expect(isContested('TOTAL EUR 50,00\nTOTAL PLN 215,00', 50, false, row => !row.includes('PLN'))).toBe(false);
  });
});
