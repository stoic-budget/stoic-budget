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

  it('does not take a savings or item-count line for the total', async () => {
    for (const [total, other] of [
      ['Summe 30,00', 'Summe Ersparnis 2,50'],
      ['Totaal 30,00', 'Totaal voordeel 2,50'],
      ['SUMME 30,00', 'Summe Posten 2'],
      ['TE BETALEN 30,00', 'Totaal aantal artikelen 2'],
    ]) {
      const document = await extractor.extractFromText(
        ['Brot 10,00', 'Kaffee 20,00', total, other].join('\n'),
      );
      expect(document.totalAmount).toBe(30);
      expect(document.lineItems).toHaveLength(2);
    }
  });

  it('keeps an amount without cents that names its currency', async () => {
    await expect(read('Widget $20', 'Gadget $9.50', 'Total $29.50')).resolves.toEqual([
      ['Widget', 20],
      ['Gadget', 9.5],
    ]);
  });

  it('reads a spaced dash before a price as a separator', async () => {
    await expect(read('Pro plan - 20.00', 'Add-on - 5.00', 'Total 25.00')).resolves.toEqual([
      ['Pro plan -', 20],
      ['Add-on -', 5],
    ]);
  });

  it('drops the list when a minus line cannot be given to one item', async () => {
    // A returned deposit, small enough for the rest to stay within the tolerance.
    await expect(
      read('Kaffee 40,00', 'Brot 10,00', 'Leergut -0,25', 'Summe 49,75'),
    ).resolves.toEqual([]);
    // A voucher for the whole purchase, and a discount larger than the line above it.
    await expect(read('Kaffee 40,00', 'Coupon -1,00', 'Summe 39,00')).resolves.toEqual([]);
    await expect(
      read('Kaffee 40,00', 'Brot 1,00', 'Rabatt -1,50', 'Summe 39,50'),
    ).resolves.toEqual([]);
  });

  it('reads a discount with a currency or grouped thousands', async () => {
    await expect(read('Kaffee 90,00', 'Rabatt -1,00 EUR', 'Summe 89,00')).resolves.toEqual([
      ['Kaffee', 89],
    ]);
    await expect(
      read('TV 100,000.00', 'Discount -1,000.00', 'Total 99,000.00'),
    ).resolves.toEqual([['TV', 99000]]);
  });

  it('keeps a product or service whose name starts with a tax word', async () => {
    await expect(
      read('Tax preparation service 50.00', 'VAT return filing 4.00', 'Total 54.00'),
    ).resolves.toEqual([
      ['Tax preparation service', 50],
      ['VAT return filing', 4],
    ]);
  });

  it('reads on past a total printed before most of the items', async () => {
    await expect(
      read('Shipping 5.00', 'Order total 30.00', 'Hosting 20.00', 'Domain 5.00'),
    ).resolves.toEqual([
      ['Shipping', 5],
      ['Hosting', 20],
      ['Domain', 5],
    ]);
  });

  it('takes a price with its tax letter from the line under the name', async () => {
    await expect(
      read('Bio Bananen', '1,99 A', 'Brot 60,00 A', 'SUMME 61,99'),
    ).resolves.toEqual([
      ['Bio Bananen', 1.99],
      ['Brot', 60],
    ]);
  });

  it('takes only a capital for a tax letter, and only after cents', async () => {
    await expect(read('Cheese 40.00', 'Protein 2.00 g', 'Total 40.00')).resolves.toEqual([
      ['Cheese', 40],
    ]);
    await expect(read('Brot 2,00', 'Platz 7 A', 'Summe 2,00')).resolves.toEqual([['Brot', 2]]);
  });

  it('strips a quantity column only when it makes the price', async () => {
    await expect(read('Cable 2 1.50 9.00', 'Total 9.00')).resolves.toEqual([
      ['Cable 2 1.50', 9],
    ]);
  });

  it('never fills a short list from the payment and tax lines under the total', async () => {
    for (const footer of [
      'Kartenzahlung 48,00',
      'Gegeben 48,00',
      'A= 7,0% 46,73 3,27 48,00',
      'VISA 48,00',
    ]) {
      await expect(read('Brot 2,00 A', 'SUMME 50,00', footer)).resolves.toEqual([]);
    }
    await expect(read('SUMME 50,00', 'Gegeben 50,00')).resolves.toEqual([]);
  });

  it('skips tax lines with a word before the figure', async () => {
    for (const tax of ['Tax CA 1.00', 'VAT incl. 1.00', 'GST included 1.00', 'MwSt enthalten 1,00']) {
      await expect(read('Cheese 40.00', tax, 'Total 40.00')).resolves.toEqual([['Cheese', 40]]);
    }
  });

  it('tells a total of the articles from their count', async () => {
    for (const other of [
      'Totaal kortingen 2,50',
      'Totaal bonus 2,50',
      'Summe Coupons 2,50',
      'Total number of items 2',
    ]) {
      const document = await extractor.extractFromText(
        ['Brot 20,00', 'Milch 10,00', 'Total 30,00', other].join('\n'),
      );
      expect(document.totalAmount).toBe(30);
    }
    await expect(read('Brot 20,00', 'Milch 10,00', 'Summe Artikel 30,00')).resolves.toHaveLength(2);
  });

  it('never lists a deduction written with a spaced minus or a currency code', async () => {
    for (const line of ['Leergut - 0,25', 'Pfand - 0,25', 'Voucher - 0,25']) {
      await expect(read('Cola 40,00', line, 'Summe 39,75')).resolves.toEqual([]);
    }
    await expect(read('Kaffee 90,00', 'Rabatt -EUR 1,00', 'Summe 89,00')).resolves.toEqual([
      ['Kaffee', 89],
    ]);
  });

  it('keeps the list past a line that takes nothing off', async () => {
    for (const line of ['You saved 0.50-', 'Rabatt -0,00']) {
      await expect(read('Kaas 2,00', line, 'Melk 3,00', 'Total 5,00')).resolves.toHaveLength(2);
    }
  });

  it('drops the list for a deduction with its minus after the figure', async () => {
    for (const line of ['Storno Butter 2,29-', 'Nachlass 2,29-', 'Gutschein 2,29-', 'Leergut 2,29-']) {
      await expect(read('Kaffee 60,00', 'Butter 2,29', line, 'SUMME 60,00')).resolves.toEqual([]);
    }
  });

  it('keeps products whose names look like payment or tax words', async () => {
    await expect(read('Bread 40.00', 'Card 1.50', 'Total 41.50')).resolves.toHaveLength(2);
    await expect(read('Kaffee 40,00', 'H 3,5% Milch 1,19', 'SUMME 41,19')).resolves.toHaveLength(2);
  });

  it('leaves the total of an invoice with a net sum as the amount payable', async () => {
    for (const [sum, tax, payable] of [
      ['Summe netto 100,00 €', 'USt 19% 19,00 €', 'Endbetrag 119,00 €'],
      ['Summe 100,00 EUR', 'MwSt 19% 19,00 EUR', 'Rechnungsbetrag 119,00 EUR'],
      ['Summe 100,00 €', 'Versand 19,00 €', 'Endsumme 119,00 €'],
      ['Suma netto 100,00 zł', 'VAT 23% 19,00 zł', 'Razem 119,00 zł'],
      ['Totaal excl. BTW € 100,00', 'BTW 21% € 19,00', 'Factuurbedrag € 119,00'],
      ['Сума без ПДВ 100,00 UAH', 'ПДВ 20% 19,00 UAH', 'До сплати 119,00 UAH'],
    ]) {
      const document = await extractor.extractFromText(
        ['Item 100,00 €', sum, tax, payable].join('\n'),
      );
      expect(document.totalAmount).toBe(119);
    }
  });

  it('keeps the payable amount of an invoice below a larger or whole sum', async () => {
    for (const [lines, payable] of [
      [['Summe 100,00 €', 'Rabatt -10,00 €', 'Rechnungsbetrag 90,00 €'], 90],
      [['Suma 100,00 zł', 'Rabat -10,00 zł', 'Razem 90,00 zł'], 90],
      [['Totaal € 100,00', 'Korting € -10,00', 'Te voldoen € 90,00'], 90],
      [['Summe netto 100 €', 'USt 19% 19 €', 'Endbetrag 119 €'], 119],
      [['Suma netto 1000 zł', 'VAT 23% 230 zł', 'Razem 1230 zł'], 1230],
    ] as const) {
      const document = await extractor.extractFromText(lines.join('\n'));
      expect(document.totalAmount).toBe(payable);
    }
  });

  it('keeps a payable amount that states its tax on the same line', async () => {
    for (const word of ['Endbetrag', 'Gesamtbetrag', 'Te betalen', 'Do zapłaty', 'Brutto']) {
      const document = await extractor.extractFromText(
        ['Item 100,00 €', 'Summe netto 100,00 €', `${word} inkl. 19% MwSt (19,00 €) 119,00 €`].join(
          '\n',
        ),
      );
      expect(document.totalAmount).toBe(119);
    }
  });

  it('takes a document at its word for a total stated above a register figure', async () => {
    for (const [lines, total] of [
      [['Beitrag 80,00 €', 'Total 80,00 €', 'Suma ubezpieczenia 50.000,00 €'], 80],
      [['К оплате 90,00', 'Скидка 10,00', 'ИТОГ 100,00'], 90],
      [['Summe 100,00 €', 'Rabatt -10 €', 'Endbetrag 90 €'], 90],
    ] as const) {
      const document = await extractor.extractFromText(lines.join('\n'));
      expect(document.totalAmount).toBe(total);
    }
  });

  it('gives a register total where only an item or nothing was read', async () => {
    for (const [lines, total] of [
      [['Kohl 1,254 kg x 1,49 EUR/kg 1,87', 'Brot 3,30', 'SUMME 5,17'], 5.17],
      [['Brot 5,17', 'SUMME 5,17', 'Gegeben 10,00', 'Rückgeld 4,83'], 5.17],
      [['Totaal 5,17', 'Totaal BTW 0,43'], 5.17],
      [['Totaal 5,17', '9% 4,74 0,43', 'Totaal 4,74 0,43'], 5.17],
      [['ИТОГ 5,17', 'ИТОГ НДС 0,86'], 5.17],
      [['Summe 100,00', 'Rabatt -10,00', 'Restbetrag 90,00'], undefined],
    ] as const) {
      const document = await extractor.extractFromText(lines.join('\n'));
      expect(document.totalAmount).toBe(total);
    }
  });

  it('never lists a whole or three-decimal deduction as bought', async () => {
    await expect(read('Хлеб 40000', 'Скидка -500', 'ИТОГО 39500')).resolves.toEqual([]);
    await expect(read('Tea 40.000', 'Discount -0.500', 'Total KWD 39.500')).resolves.toEqual([]);
    await expect(read('Milk 1000', 'Void Milk -1000', 'Total 1000')).resolves.toEqual([]);
  });

  it('takes no order heading for an item', async () => {
    for (const heading of ['Order 10045 $30.00', 'You paid $30.00']) {
      await expect(
        read(heading, 'Total $30.00', 'Hosting $20.00', 'Domain $10.00'),
      ).resolves.not.toContainEqual([expect.stringMatching(/Order|paid/), 30]);
    }
  });

  it('never lists the cash handed over as the only item', async () => {
    for (const paid of ['Bar 50,00', 'BAR EUR 50,00', 'EC-Karte 50,00', 'Bargeld 50,00']) {
      await expect(read('SUMME EUR 50,00', paid)).resolves.toEqual([]);
    }
  });

  it('takes no dash inside a code, a date or a card number for a minus', async () => {
    for (const line of [
      'Discount code: SPRING-20',
      'Coupon valid until 2026-12-31',
      'Bonus card 1234-5678',
    ]) {
      await expect(read('Brot 2,00', line, 'Milch 3,00', 'Summe 5,00')).resolves.toHaveLength(2);
    }
  });

  it('takes no unknown heading for the only item', async () => {
    for (const heading of ['Order #A-10045 $30.00', 'Payment to Acme 30.00 USD']) {
      await expect(
        read(heading, 'Total $30.00', 'Hosting $20.00', 'Domain $10.00'),
      ).resolves.toEqual([]);
    }
    await expect(read('Invoice 2024 template 20.00', 'Total 20.00')).resolves.toHaveLength(1);
  });

  it('keeps a whole price the list needs, and a product called Bar', async () => {
    await expect(read('Widget 20', 'Gadget 9.50', 'Total 29.50')).resolves.toHaveLength(2);
    await expect(read('Bar 3.00', 'Bar soap 2.00', 'TOTAL 5.00')).resolves.toHaveLength(2);
  });

  it('takes no tax letter after a figure without cents', async () => {
    await expect(read('Roti 17500', 'Block 7 A', 'TOTAL 17500')).resolves.toEqual([['Roti', 17500]]);
  });

  it('still drops everything when the lines do not add up', async () => {
    await expect(read('Kohl 1,49 A', 'Brot 2,00 A', 'SUMME EUR 9,99')).resolves.toEqual([]);
  });
});
