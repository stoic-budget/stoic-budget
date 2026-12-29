import { beforeAll, describe, expect, it } from 'vitest';
import { DocumentClassifierService } from '@/modules/parsing/services/document-classifier.service';
import { OcrService } from '@/modules/parsing/services/ocr.service';
import { TransactionTypeDetectorService } from '@/modules/parsing/services/transaction-type-detector.service';
import { UniversalAmountParser } from '@/modules/parsing/services/universal-amount-parser.service';
import { UniversalExtractorService } from '@/modules/parsing/services/universal-extractor.service';

// Layouts copied from shop receipts; every shop, product and figure is made up.
describe('line items of a shop receipt', () => {
  let extractor: UniversalExtractorService;

  beforeAll(() => {
    extractor = new UniversalExtractorService(
      new UniversalAmountParser(),
      new TransactionTypeDetectorService(),
      new DocumentClassifierService(),
      new OcrService(),
    );
  });

  const read = async (...lines: string[]) => {
    const document = await extractor.extractFromText(lines.join('\n'));
    return document.lineItems.map(item => [item.description, item.amount]);
  };

  it('reads prices followed by a tax letter, and stops at the total', async () => {
    await expect(
      read(
        'ACME MARKT',
        'Musterstr. 7',
        '12345 Musterstadt',
        'Weisskohl 1,49 A',
        'Rote Bete o. Haut 0,99 A',
        'Spuelschwamm 2,69 B *',
        'SUMME EUR 5,17',
        'BAR 10,00',
        'Rueckgeld 4,83',
        'MwSt 7% 0,16 2,48',
      ),
    ).resolves.toEqual([
      ['Weisskohl', 1.49],
      ['Rote Bete o. Haut', 0.99],
      ['Spuelschwamm', 2.69],
    ]);
    await expect(read('Cabbage 1.49 F', 'Bread 2.00 T', 'TOTAL 3.49')).resolves.toEqual([
      ['Cabbage', 1.49],
      ['Bread', 2],
    ]);
  });

  it('does not count a quantity line as another item', async () => {
    await expect(
      read(
        'Joghurt 2,38 A',
        '  2 Stk x 1,19',
        'Weisskohl 1,87 A',
        '1,254 kg x 1,49 EUR/kg',
        'Mais 0,98 A',
        '2 x 0,49',
        'zu zahlen 5,23',
      ),
    ).resolves.toEqual([
      ['Joghurt', 2.38],
      ['Weisskohl', 1.87],
      ['Mais', 0.98],
    ]);
  });

  it('takes quantity, price and total written on the item line', async () => {
    await expect(
      read(
        'Капуста белокочанная свежая весовая 1.250 x 180.00 = 225.00',
        'Молоко 2 шт х 90.00 180.00',
        'ИТОГ 405.00',
      ),
    ).resolves.toEqual([
      ['Капуста белокочанная свежая весовая', 225],
      ['Молоко', 180],
    ]);
  });

  it('joins a name with the quantity line that carries its price', async () => {
    await expect(
      read(
        'PARAGON FISKALNY',
        'KAPUSTA BIALA C 5900000000017',
        '2 x2,93 5,86C',
        'SzynkaWiejska t',
        '1,100KG x20,00 22,00C',
        'Woda 1SZT x1,99 1,99A',
        'SPRZEDAZ OPODATKOWANA A 1,99',
        'PTU A 23% 0,37',
        'SUMA PTU 0,37',
        'SUMA PLN 29,85',
      ),
    ).resolves.toEqual([
      ['KAPUSTA BIALA', 5.86],
      ['SzynkaWiejska t', 22],
      ['Woda', 1.99],
    ]);
  });

  it('takes a discount off the item printed above it', async () => {
    await expect(
      read(
        'Kapusta biala 8,42C',
        'OPUST Z Karta -5,28C',
        'SYROP 2 x5,75 11,50C',
        'Rabat -2,32',
        '9,18C',
        'Kaffee 4,00 B',
        'RABATT 1,00-',
        'SUMA PLN 15,32',
      ),
    ).resolves.toEqual([
      ['Kapusta biala', 3.14],
      ['SYROP', 9.18],
      ['Kaffee', 3],
    ]);
  });

  it('never lists a discount or a deposit return as something bought', async () => {
    await expect(
      read('Kaffee 4,00', 'Wurst 3,00', 'Leergut -3,00', 'Summe 4,00'),
    ).resolves.toEqual([]);
    // A voucher off the whole purchase belongs to no one item: the lines then do not add up.
    await expect(
      read('Kaffee 4,00', 'Wurst 3,00', 'Zwischensumme 7,00', 'Rabatt -2,00', 'Summe 5,00'),
    ).resolves.toEqual([]);
  });

  it('skips subtotal, tax and rounding lines', async () => {
    await expect(
      read(
        'Cola 2,92',
        'Statiegeld fles 1,00',
        'Subtotaal 3,92',
        'Afronding 0,03',
        'Te betalen 3,95',
        'Contant 5,00',
      ),
    ).resolves.toEqual([
      ['Cola', 2.92],
      ['Statiegeld fles', 1],
    ]);
    await expect(
      read('Cabbage $1.49', 'SUBTOTAL $1.49', 'TAX $0.12', 'TOTAL $1.61', 'CASH $2.00'),
    ).resolves.toEqual([['Cabbage', 1.49]]);
  });

  it('does not count a GST line as something bought', async () => {
    await expect(
      read('A 1 sandwich 1.90', 'A 2 mint tea 3.00', 'GST RM: 0.28', 'Total RM inc. GST: 4.90'),
    ).resolves.toEqual([
      ['A 1 sandwich', 1.9],
      ['A 2 mint tea', 3],
    ]);
  });

  it('carries on past a running subtotal in the middle of the list', async () => {
    await expect(
      read('Brot 2,00', 'SUMME 2,00', 'Milch 1,00', 'SUMME 3,00'),
    ).resolves.toEqual([
      ['Brot', 2],
      ['Milch', 1],
    ]);
  });

  it('strips a VAT column, also when the price sits on the line below the name', async () => {
    await expect(
      read(
        'Пельмени порция НДС 20% *144.00',
        'Морс в бутылке 0,5 л',
        'НДС 20% *112.00',
        'ИТОГ *256.00',
        'СУММА НДС 20% *42.67',
        'НАЛИЧНЫМИ *300.00',
      ),
    ).resolves.toEqual([
      ['Пельмени порция', 144],
      ['Морс в бутылке 0,5 л', 112],
    ]);
  });

  it('knows Ukrainian and Hebrew total words and a quantity column', async () => {
    await expect(read('Пакет 1,45 А', 'СУМА 1,45', 'ГОТІВКА 2,00')).resolves.toEqual([
      ['Пакет', 1.45],
    ]);
    await expect(
      read('לחם 1 7.00 7.00', 'חלב 2 6.50 13.00', 'סה"כ לתשלום: 20.00', 'עודף 30.00'),
    ).resolves.toEqual([
      ['לחם', 7],
      ['חלב', 13],
    ]);
  });

  it('ignores whole numbers from the header when the total is printed with decimals', async () => {
    await expect(
      read('Market 8263', 'Register 5', 'Brot 2,00', 'Milch 1,00', 'Summe 3,00'),
    ).resolves.toEqual([
      ['Brot', 2],
      ['Milch', 1],
    ]);
  });

  it('reads on when the total is also printed above the items', async () => {
    await expect(
      read('PMB 689', 'Amount due 30.00', 'Hosting 20.00', 'Domain 10.00', 'Total 30.00'),
    ).resolves.toEqual([
      ['Hosting', 20],
      ['Domain', 10],
    ]);
  });

  it('keeps whole amounts in a currency that prints none', async () => {
    await expect(read('Roti 17500', 'Susu 46000', 'TOTAL 63500')).resolves.toEqual([
      ['Roti', 17500],
      ['Susu', 46000],
    ]);
  });

  it('still drops everything when the lines do not add up', async () => {
    await expect(read('Kohl 1,49 A', 'Brot 2,00 A', 'SUMME EUR 9,99')).resolves.toEqual([]);
  });
});
