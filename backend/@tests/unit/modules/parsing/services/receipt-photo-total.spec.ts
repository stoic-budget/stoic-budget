import type { PhotoReading } from '@/common/utils/photo-reader/read-photo';
import { DocumentClassifierService } from '@/modules/parsing/services/document-classifier.service';
import type { OcrService } from '@/modules/parsing/services/ocr.service';
import { TransactionTypeDetectorService } from '@/modules/parsing/services/transaction-type-detector.service';
import { UniversalAmountParser } from '@/modules/parsing/services/universal-amount-parser.service';
import { UniversalExtractorService } from '@/modules/parsing/services/universal-extractor.service';

const reader = vi.hoisted(() => ({ page: undefined as unknown }));
vi.mock('@/common/utils/photo-reader/read-photo', () => ({
  photoReaderReady: () => true,
  readPhoto: async () => reader.page,
}));

const extractor = new UniversalExtractorService(
  new UniversalAmountParser(),
  new TransactionTypeDetectorService(),
  new DocumentClassifierService(),
  {} as OcrService,
);

/** The total stored for a receipt written as "Buds 40,00 | TOTAL 50,00": a row's last figure stands on the right. */
async function totalOf(receipt: string): Promise<number | undefined> {
  const rows = ['ACME Store', ...receipt.split(' | ')];
  const boxes = rows.flatMap((row, i) => {
    const [, left, right] = /^(.*?)\s?(-?\$?\d+[.,]\d{2})?$/.exec(row) as RegExpExecArray;
    const box = (t: string, x: number) => {
      const [x1, top, bottom] = [x + t.length * 14, i * 40, i * 40 + 28];
      return { q: [[x, top], [x1, top], [x1, bottom], [x, bottom]], t, c: 0.95 };
    };
    return [...(left ? [box(left, 10)] : []), ...(right ? [box(right, 700 - right.length * 14)] : [])];
  });
  reader.page = { kind: 'read', height: rows.length * 40, boxes } satisfies PhotoReading;
  const { totalAmount } = await extractor.extractFromImage(Buffer.from('photo'), 'image/jpeg', { scanType: 'receipt' });
  return totalAmount;
}

const fifty = (rest: string) => `Buds 40,00 | Case 10,00 | ${rest}`;
const hundred = (rest: string) => `Buds 60,00 | Case 40,00 | ${rest}`;
const usd = (rest: string) => `Buds 40.00 | Case 10.00 | ${rest}`;

// Receipts on which a figure other than the total could be stored: [rows, the total].
const PLAIN: [string, number][] = [
  // A sum above the final total.
  ['Buds 13,00 | Case 10,00 | Summe 23,00 | Trinkgeld 2,00 | Gesamt EUR 25,00 | EC-Karte 25,00', 25],
  ['Buds 13,00 | Case 10,00 | Punkte-Rabatt -3,00 | Summe 20,00 | Trinkgeld 2,00 | Gesamt EUR 22,00', 22],
  [hundred('Summe 100,00 | zzgl. MwSt 19% 19,00 | Gesamt EUR 119,00'), 119],
  [hundred('Summe 100,00 | MwSt 19,00 | Betrag gesamt EUR 119,00'), 119],
  [hundred('Summe 100,00 | MwSt 19,00 | Gesamtbetrag inkl. USt | EUR 119,00'), 119],
  [hundred('Summe 100,00 | Rabatt -10,00 | Gesamt EUR 90,00'), 90],
  ['Buds 40,00 | Case 22,62 | Zwischensumme 62,62 | Rabatt -7,00 | Betrag gesamt 55,62', 55.62],
  ['Buds 40,00 | Case 30,59 | Suma 70,59 | Rabat -7,00 | Kwota do zapłaty 63,59', 63.59],
  [fifty('Summe 50,00 | Trinkgeld 5,00 | Gesamt EUR 55,00 | EC-Karte 55,00 | Summe 46,22 8,78'), 55],
  [fifty('Totale ricambi 50,00 | Cambio olio 30,00 | Totale EUR 80,00'), 80],
  // Cash handed over and change.
  [usd('TOTAL USD 50.00 | Amount paid 60.00 | Change 10.00 | VAT 8.33'), 50],
  [usd('Subtotal 50.00 | Sales tax 4.00 | TOTAL USD 54.00 | Amount paid 60.00 | Change 6.00 | Cash 60.00'), 54],
  [fifty('Gesamt EUR 50,00 | Gegeben 60,00 | Rückgeld 10,00 | MwSt 7,98'), 50],
  // The printed total stays when a card was charged a tip, or points paid a part.
  [usd('Total $50.00 | Tip 10.00 | Amount charged 60.00'), 50],
  [usd('TOTAL USD 50.00 | Points -5.00 | Amount paid 45.00'), 50],
  [usd('TOTAL USD 50.00 | Includes VAT 8.33 | Tip 10.00 | Amount charged 60.00'), 50],
  [fifty('Summe EUR 50,00 | Trinkgeld 5,00 | EC-Karte 55,00'), 50],
  [usd('TOTAL $50.00 | Gift card -$20.00 | Amount paid $30.00'), 50],
  // The part of one tax rate.
  [fifty('Summe EUR 50,00 | Summe A inkl. 19% MwSt 40,00 | Summe B inkl. 7% MwSt 10,00'), 50],
  ...['EC-Karte -50,00', 'Bar -60,00', 'Rückgeld -10,00'].map((row): [string, number] => [
    fifty(`Summe EUR 50,00 | ${row} | Summe B inkl. 7% MwSt 10,00 | Summe A inkl. 19% MwSt 40,00`),
    50,
  ]),
  [fifty('Artikel gesamt 2,00 | Summe EUR 50,00'), 50],
];

const UNSURE: [string, number][] = [
  // A sum above the final total.
  [hundred('Summe 100,00 | MwSt 19,00 | Gesamt inkl. MwSt 119,00'), 119],
  [hundred('Summe 100,00 | Rabatt -10,00 | Betrag gesamt 90,00'), 90],
  [fifty('Summe 50,00 | Payback Rabatt -5,00 | Gesamt EUR 45,00'), 45],
  ['Buds 40,00 | Case 30,59 | Summe 70,59 | Rabatt -7,00 | MwSt 6,10 | Betrag gesamt 69,69', 69.69],
  // A discount, then only what was paid.
  ['Buds 60.00 | Case 40.00 | Total $100.00 | Discount -$10.00 | Amount paid $90.00', 90],
  ['Buds 60.00 | Case 40.00 | Total 100.00 | Coupon -10.00 | Amount charged 90.00 | VISA 90.00', 90],
  ['Buds 40.00 | Case 30.59 | Total 70.59 | Discount -7.00 | Tax 6.10 | Amount paid 69.69', 69.69],
  // A tax or a fee, then only what was paid.
  ...['Sales tax', 'Delivery fee'].flatMap(extra =>
    ['Amount paid 56.10', 'Amount charged $56.10', 'Amount paid 56.10 | VISA 56.10', 'VISA 56.10'].map(
      (paid): [string, number] => [usd(`Total 50.00 | ${extra} 6.10 | ${paid}`), 56.1],
    ),
  ),
  [usd('Total 50.00 | Sales tax 6.10 | Tip 5.00 | Amount paid 61.10'), 56.1],
  [fifty('Summe 50,00 | Liefergebühr 4,90 | EC-Karte 54,90'), 54.9],
  // Cash handed over and change.
  [usd('TOTAL USD 50.00 | Total paid 60.00 | Change 10.00 | VAT 8.33'), 50],
  ...['Wechselgeld', 'Zurück', 'Restgeld', 'Herausgabe', 'Vuelto', 'Växel', 'Byttepenge', 'Vráceno'].map(
    (change): [string, number] => [fifty(`Summe 50,00 | Zahlbetrag 60,00 | ${change} 10,00 | MwSt 7,98`), 50],
  ),
  [fifty('Summe EUR 50,00 | Punkte -5,00 | Zahlbetrag 45,00'), 50],
  // The part of one tax rate.
  [fifty('Totaal 50,00 | Totaal incl. BTW laag 10,00 | Totaal incl. BTW hoog 40,00'), 50],
  [fifty('Summe EUR 50,00 | Ihr Rabatt heute 3,00 | Summe B inkl. 7% MwSt 10,00 | Summe A inkl. 19% MwSt 40,00'), 50],
  [
    'Buds 50,00 | Case 50,00 | Gesamt 100,00 | Gutschein -20,00 | EC-Karte 80,00 | Summe A inkl. 19% MwSt 50,00 | Summe B inkl. 7% MwSt 50,00',
    100,
  ],
  [
    hundred(
      'Gesamt inkl. MwSt 100,00 | Gutschein -20,00 | EC-Karte 80,00 | Summe A inkl. 19% MwSt 60,00 | Summe B inkl. 7% MwSt 40,00',
    ),
    100,
  ],
  ['Buds 20,00 | Case 60,00 | Total 80,00 | VISA 80,00 | Total A TTC 20,00 | Total B TTC 60,00', 80],
  // A total the list knows by another word, cash called a total, and a card charged less than a sum.
  [usd('Subtotal 50.00 | Coupon -5.00 | Balance due 45.00 | Total paid 60.00 | Change 15.00 | VAT 7.50'), 45],
  [usd('TOTAL USD 50.00 | Total paid 60.00 | Change 10.00'), 50],
  [usd('Subtotal 50.00 | Gift card -5.00 | Amount charged 45.00'), 45],
  // A final total in words no list knows, or with a second currency or no cents.
  [usd('Total 50.00 | Tax 20% 10.00 | Total with tax USD 60.00'), 60],
  [usd('Total 50.00 | Tax 20% 10.00 | Total after tax 60.00 | VISA 60.00'), 60],
  [usd('Total 50.00 | Tip 5.00 | Grand total USD 55.00  CHF 48.00'), 55],
  [usd('Total 50.00 | Tip 5.00 | Grand total 55'), 55],
  [usd('Total 50.00 | Coupon -5.00 | Final price 45.00'), 45],
  [fifty('Totaal 50,00 | BTW 21% 10,50 | Totaal met BTW EUR 60,50'), 60.5],
  [fifty('Totale 50,00 | IVA 22% 11,00 | Totale con IVA EUR 61,00'), 61],
  [fifty('Totale 50,00 | Mancia 5,00 | Da pagare 55,00'), 55],
  [fifty('Summe 50,00 | MwSt 9,50 | Gesamt mit MwSt 59,50'), 59.5],
  [fifty('Summe 50,00 | Trinkgeld 5,00 | Endpreis 55,00'), 55],
  [fifty('Summe 50,00 | Rabatt -5,00 | Endpreis 45,00'), 45],
  [fifty('Razem 50,00 | VAT 23% 11,50 | Razem z VAT 61,50'), 61.5],
  [fifty('Итого 50,00 | НДС 20% 10,00 | Итого с НДС 60,00'), 60],
  [fifty('Yhteensä 50,00 | Tippi 5,00 | Loppusumma 55,00'), 55],
  [fifty('Összesen 50,00 | Kedvezmény -5,00 | Végösszeg 45,00'), 45],
  [fifty('Summe 50,00 | Trinkgeld 5,00 | Gesamt 55 €'), 55],
  [usd('Total 50.00 | Tip 5.00 | Grand total 55 USD'), 55],
  [fifty('Summe 50,00 | Trinkgeld 5 | Endpreis 55,-'), 55],
  [fifty('Summe 50,00 | Nachlass −5,00 | Endpreis 45,00'), 45],
  [fifty('Totale 50,00 | Riduzione -EUR 5,00 | Da pagare 45,00'), 45],
  [fifty('Summe 50,00 | Aktion (5,00) | Endpreis 45,00'), 45],
  [usd('Total 50.00 | Markdown 5.00 | You pay 45.00'), 45],
  [fifty('Totale 50,00 | IVA A 3,00 | Mancia 5,00 | IVA B 2,00 | Da pagare 55,00'), 55],
  // A number that is no money between two extras.
  [fifty('Summe 50,00 | Trinkgeld 3,00 | Tisch 4 | Service 2,00 | Endpreis 55,00'), 55],
  [fifty('Summe 50,00 | Rabatt -5,00 | Kasse 3 | Rabatt -2,00 | Endpreis 43,00'), 43],
  [usd('Total before savings 50.00 | Savings -5.00 | Total after savings 45.00'), 45],
  // Cash and change under a word for a total.
  [fifty('Endpreis 50,00 | Summe Bar 60,00 | Rückgeld 10 | MwSt 7,98'), 50],
  [usd('Total 50.00 | Sales tax 6.10 | Cash 70.00 | Change 13.90'), 56.1],
  [fifty('Summe 50,00 | Liefergebühr 4,90 | Bar 70,00 | Rückgeld 15,10'), 54.9],
  [fifty('Endpreis 50,00 | Summe Bar 60,00 | Beleg 12 | Rückgeld 10,00'), 50],
  ['Buds 40,00 | Case 9,98 | Summe 49,98 | Rundung 0,02 | Total paid 60,00 | Change 10,00', 49.98],
  ['Buds 40,00 | Case 10,02 | Summe 50,02 | Rundung -0,02 | Summe Bar 60,00 | Rückgeld 10,00', 50],
  [fifty('Summe 50,00 | Gesamt 50,00 | Summe Bar 60,00 | Rückgeld 10,00 | MwSt 7,98'), 50],
  [fifty('Totaal 50,00 | Totaal contant 60,00 | Wisselgeld 10,00'), 50],
  [fifty('СУМА 50,00 | Сума готівка 60,00 | Решта 10,00'), 50],
  [fifty('I alt 50,00 | Total kontant 60,00 | Byttepenge 10,00'), 50],
  // Savings, and a price on every row.
  ...['Gesamt gespart', 'Summe gespart', 'Total saved'].map(
    (saved): [string, number] => [`Cheese 5,00 | Bread 5,00 | Summe 10,00 | ${saved} 5,00`, 10],
  ),
  ['Buds Gesamtpreis 40,00 | Case Gesamtpreis 10,00 | Summe EUR 50,00', 50],
];

describe('the total stored for a receipt photo', () => {
  it.each(PLAIN)('%s: %s', async (receipt, total) => {
    expect(await totalOf(receipt)).toBe(total);
  });

  it.each(UNSURE)('%s: %s or none, never another figure', async (receipt, total) => {
    expect([total, undefined]).toContain(await totalOf(receipt));
  });

  it('reads a long scan full of totals about as fast as one full of goods', async () => {
    const timeOf = async (name: (i: number) => string) => {
      const rows = Array.from({ length: 2000 }, (_, i) => `${name(i)} ${10 + (i % 80)},00`);
      const started = performance.now();
      await totalOf([...rows, 'TOTAL 50,00'].join(' | '));
      return performance.now() - started;
    };
    await timeOf(() => 'Buds');
    const goods = await timeOf(() => 'Buds');
    const totals = await timeOf(i => `TOTAL ${i % 2 ? 'Rabatt' : 'Punkte'}`);

    // Compared, not timed: a busy machine slows both. Walking back for every row took 15 times as long.
    expect(totals / goods).toBeLessThan(6);
  }, 60_000);
});
