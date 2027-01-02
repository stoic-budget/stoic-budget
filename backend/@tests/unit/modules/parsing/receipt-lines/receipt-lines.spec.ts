import type { TextBox } from '@/common/utils/photo-reader/photo-job';
import { readReceiptLines } from '@/modules/parsing/receipt-lines/receipt-lines';
import { fromBoxes } from '@/modules/parsing/receipt-lines/rows';

const CHAR = 14;
const WIDTH = 480;
const ROW = 40;

/**
 * An invented receipt as the photo reader gives it: a box per text, the left one from the left
 * edge and the right one ending at the right edge, turned by `tilt` radians as a hand-held photo is.
 */
function receipt(rows: (string | [string, string])[], tilt = 0): TextBox[] {
  const turn = ([x, y]: number[]) => [
    x * Math.cos(tilt) - y * Math.sin(tilt),
    x * Math.sin(tilt) + y * Math.cos(tilt),
  ];
  const box = (t: string, x0: number, y0: number): TextBox => {
    const [x1, y1] = [x0 + t.length * CHAR, y0 + 28];
    return { q: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(turn), t, c: 0.95 };
  };
  return rows.flatMap((row, i) => {
    const [left, right] = typeof row === 'string' ? [row, ''] : row;
    return [
      ...(left ? [box(left, 10, i * ROW)] : []),
      ...(right ? [box(right, WIDTH - right.length * CHAR, i * ROW)] : []),
    ];
  });
}

const read = (rows: (string | [string, string])[], tilt?: number) =>
  readReceiptLines(fromBoxes(receipt(rows, tilt)));

describe('readReceiptLines', () => {
  const ROWS: (string | [string, string])[] = [
    'ACME Store',
    '18.11.2026 14:05',
    ['Wireless Buds', '40,00'],
    ['Charging Case', '10,00'],
    ['Gift Wrap', '5,50'],
    ['TOTAL', '55,50'],
    ['CARD', '55,50'],
  ];
  const ITEMS = [
    { name: 'Wireless Buds', amount: 40 },
    { name: 'Charging Case', amount: 10 },
    { name: 'Gift Wrap', amount: 5.5 },
  ];

  it.each([0, 0.05, -0.05])('reads a list that adds up, tilted by %s', tilt => {
    expect(read(ROWS, tilt)).toEqual({ outcome: 'checked', total: 55.5, items: ITEMS });
  });

  it('takes a discount into the list', () => {
    const rows = [...ROWS];
    rows.splice(5, 2, ['Discount', '-5,50'], ['TOTAL', '50,00']);
    const { outcome, total, items } = read(rows);

    expect({ outcome, total }).toEqual({ outcome: 'checked', total: 50 });
    expect(items.reduce((sum, item) => sum + item.amount, 0)).toBeCloseTo(50);
  });

  it('gives a list that does not add up as a draft, and by how much', () => {
    const rows = ROWS.filter(row => row[0] !== 'Charging Case');

    expect(read(rows)).toEqual({
      outcome: 'draft',
      total: 55.5,
      items: [ITEMS[0], ITEMS[2]],
      difference: 10,
    });
  });

  it('gives no total when no line states one and nothing adds up', () => {
    const { outcome, total } = read(['ACME Store', ['Wireless Buds', '40,00'], ['Charging Case', '10,00']]);

    expect(outcome).not.toBe('checked');
    expect(total).toBeNull();
  });

  it('finds nothing where there are no amounts', () => {
    expect(read(['ACME Store', 'Thank you'])).toEqual({ outcome: 'none', total: null, items: [] });
    expect(readReceiptLines(fromBoxes([]))).toEqual({ outcome: 'none', total: null, items: [] });
  });

  it.each([
    // Every sum and tax row is one more place where the list may end, and one more sum to try.
    ['tax rows between', (i: number) => (i % 2 ? `Item ${i} Buds` : `VAT ${i}`)],
    ['totals between', (i: number) => (i % 2 ? `Item ${i} Buds` : `TOTAL ${i}`)],
  ])('gives up on a long list with %s without holding the server or its memory', (_case, name) => {
    const many = Array.from({ length: 1000 }, (_, i): [string, string] => [
      name(i),
      `${1 + ((i * 7) % 40)},${10 + ((i * 13) % 90)}`,
    ]);
    const before = process.memoryUsage().heapUsed;
    const started = performance.now();
    const { outcome } = read([...many, ['TOTAL', '99999,99']]);

    expect(outcome).toBe('draft');
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(200_000_000);
  });
});

// Every total word of the text reader (`receipt-figures.util.ts`), where the list must not stop at
// the sum above it. "оплата", "Amount paid" and "Amount charged" are left out: they head the money
// handed over, which is not the total when it differs.
describe('the total words of the text reader', () => {
  it.each([
    'Total',
    'Grand total',
    'Total amount',
    'Amount due',
    'Amount to pay',
    'ИТОГО',
    'ИТОГ',
    'Сумма',
    'Всего',
    'К оплате',
    'Celkem',
    'Сума',
    'Summe',
    'Zu zahlen',
    'Gesamtbetrag',
    'Gesamtsumme',
    'Suma',
    'Do zapłaty',
    'Totaal',
    'Te betalen',
    'סה"כ',
    'Rechnungsbetrag',
    'Endbetrag',
    'Endsumme',
    'Zahlbetrag',
    'Gesamt',
    'Razem',
    'Factuurbedrag',
    'Te voldoen',
    'До сплати',
    'Zu bezahlen',
    'Bruttobetrag',
    'Gesamtpreis',
    'Restbetrag',
    'Należność',
  ])('takes "%s" under a smaller sum as the total', word => {
    const result = read([
      'ACME Store',
      ['Wireless Buds', '13,00'],
      ['Charging Case', '10,00'],
      ['Summe', '23,00'],
      ['Tip', '2,00'],
      [word, '25,00'],
    ]);

    expect(result.total).toBe(25);
  });

  it('takes a final total smaller than the sum above it', () => {
    const result = read([
      'ACME Store',
      ['Wireless Buds', '90,00'],
      ['Charging Case', '10,00'],
      ['Summe', '100,00'],
      ['Rabatt', '-10,00'],
      ['Gesamt', '90,00'],
    ]);

    expect(result.total).toBe(90);
  });

  const GOODS: [string, string][] = [
    ['Wireless Buds', '40,00'],
    ['Charging Case', '10,00'],
  ];

  it.each<[string, [string, string][]]>([
    ['cash and change', [['TOTAL', '50,00'], ['Amount paid', '60,00'], ['Change', '10,00'], ['VAT', '8,33']]],
    ['cash, change due', [['TOTAL', '50,00'], ['Amount paid', '60,00'], ['Change due', '10,00'], ['Cash', '60,00']]],
    ['"total paid" in cash', [['TOTAL', '50,00'], ['Total paid', '60,00'], ['Change', '10,00'], ['VAT', '8,33']]],
    ['cash under a German sum', [['Summe EUR', '50,00'], ['Zahlbetrag bar', '60,00'], ['Rückgeld', '10,00'], ['MwSt', '7,98']]],
    ['points', [['TOTAL', '50,00'], ['Points', '-5,00'], ['Amount paid', '45,00']]],
    ['Payback points', [['Summe EUR', '50,00'], ['Payback', '-5,00'], ['Zahlbetrag', '45,00']]],
    ['points under a German sum', [['Summe EUR', '50,00'], ['Punkte', '-5,00'], ['Zahlbetrag', '45,00']]],
    ['a gift card', [['TOTAL', '50,00'], ['Gift card', '-20,00'], ['Amount paid', '30,00']]],
    ['a tip on a German card line', [['Summe EUR', '50,00'], ['Trinkgeld', '10,00'], ['Zahlbetrag Karte', '60,00']]],
    ['a tip', [['TOTAL', '50,00'], ['Tip', '10,00'], ['Amount charged', '60,00']]],
  ])('keeps the printed total beside %s', (_case, rows) => {
    expect(read(['ACME Store', ...GOODS, ...rows])).toEqual({
      outcome: 'checked',
      total: 50,
      items: [
        { name: 'Wireless Buds', amount: 40 },
        { name: 'Charging Case', amount: 10 },
      ],
    });
  });

  it.each<[string, [string, string][]]>([
    ['Wechselgeld', [['Summe EUR', '50,00'], ['Zahlbetrag', '60,00'], ['Wechselgeld', '10,00'], ['MwSt', '7,98']]],
    ['Zurück', [['Summe EUR', '50,00'], ['Zahlbetrag', '60,00'], ['Zurück', '10,00'], ['MwSt', '7,98']]],
    ['Your change', [['TOTAL', '50,00'], ['Total paid', '60,00'], ['Your change', '10,00'], ['VAT', '8,33']]],
    ['Cash change', [['TOTAL', '50,00'], ['Total paid', '60,00'], ['Cash change', '10,00'], ['VAT', '8,33']]],
  ])('does not take the change, "%s", for one of the goods', (_case, rows) => {
    const { total, items } = read(['ACME Store', ...GOODS, ...rows]);

    expect({ total, goods: items.length }).toEqual({ total: 50, goods: 2 });
  });

  it.each(['Cambio de aceite', 'Cambio olio', 'Change oil'])(
    'keeps "%s" among the goods: no cash was given that it is the rest of',
    work => {
      const rows: [string, string][] = [['Total parts', '50,00'], [work, '30,00'], ['Total EUR', '80,00']];

      expect(read(['ACME Garage', ...GOODS, ...rows]).total).toBe(80);
    },
  );

  it.each(['Gesamtbetrag inkl. USt', 'Gesamt inkl. MwSt', 'Summe einschl. MwSt', 'Total incl. VAT'])(
    'takes "%s" for the total, not for a tax',
    word => {
      const rows: [string, string][] = [['Summe', '50,00'], ['zzgl. USt 19%', '9,50'], [word, '59,50']];

      expect(read(['ACME Store', ...GOODS, ...rows]).total).toBe(59.5);
    },
  );

  it.each<[string, [string, string]]>([
    ['the sums of a VAT table', ['Summe 46,22', '8,78']],
    ['the VAT alone', ['Summe Ust', '8,78']],
    ['what was paid in all', ['Total paid', '60,00']],
  ])('takes "Gesamt" for the total above %s', (_case, below) => {
    const tip: [string, string][] = [['Summe', '50,00'], ['Trinkgeld', '5,00'], ['Gesamt EUR', '55,00']];

    expect(read(['ACME Cafe', ...GOODS, ...tip, ['EC-Karte', '55,00'], below]).total).toBe(55);
  });

  it('takes "Gesamtpreis" on every item for a price, not for the total', () => {
    const result = read([
      'ACME Store',
      ['Wireless Buds Gesamtpreis', '40,00'],
      ['Charging Case Gesamtpreis', '10,00'],
      ['Summe EUR', '50,00'],
    ]);

    expect({ total: result.total, goods: result.items.length }).toEqual({ total: 50, goods: 2 });
  });

  it.each(['Artikel gesamt', 'Gewicht gesamt kg'])(
    'keeps the printed total under "%s", with a row not read too',
    counted => {
      const sum: [string, string][] = [[counted, '2,00'], ['Summe EUR', '50,00']];
      expect(read(['ACME Store', ...GOODS, ...sum]).total).toBe(50);
      expect(read(['ACME Store', GOODS[0], ...sum]).total).toBe(50);
    },
  );

  it('takes "Gesamtpreis" under every item for its price too', () => {
    const result = read([
      'ACME Store',
      'Wireless Buds',
      ['Gesamtpreis', '40,00'],
      'Charging Case',
      ['Gesamtpreis', '10,00'],
      ['Summe EUR', '50,00'],
    ]);

    expect({ total: result.total, goods: result.items.length }).toEqual({ total: 50, goods: 2 });
  });

  it.each<[string, [string, string][]]>([
    ['Summe', [['Summe A inkl. 19% MwSt', '40,00'], ['Summe B inkl. 7% MwSt', '10,00']]],
    ['Totaal', [['Totaal incl. BTW laag', '10,00'], ['Totaal incl. BTW hoog', '40,00']]],
    ['Total', [['Total 19% incl. VAT', '40,00'], ['Total 7% incl. VAT', '10,00']]],
    ['Gesamt', [['Gesamt 19% inkl. MwSt', '40,00'], ['Gesamt 7% inkl. MwSt', '10,00']]],
  ])('does not take the part of one VAT rate for the total: "%s"', (word, rates) => {
    expect(read(['ACME Store', ...GOODS, [word, '50,00'], ...rates]).total).toBe(50);
  });

  it('takes a total "incl. VAT" that a discount made smaller than the sum above', () => {
    const rows: [string, string][] = [['Summe', '50,00'], ['Rabatt', '-10,00'], ['Gesamt inkl. MwSt', '40,00']];

    expect(read(['ACME Store', ...GOODS, ...rows]).total).toBe(40);
  });

  it('takes what was charged when no total is printed', () => {
    const rows: [string, string][] = [['Subtotal', '50,00'], ['Tip', '10,00'], ['Amount charged', '60,00']];

    expect(read(['ACME Store', ...GOODS, ...rows]).total).toBe(60);
  });

  it.each<[string, [string, string][], number]>([
    ['"Betrag gesamt" above the sum and its VAT', [['Summe', '50,00'], ['MwSt 19%', '9,50'], ['Betrag gesamt EUR', '59,50']], 59.5],
    ['"Rechnung gesamt" after a reduction', [['Summe', '50,00'], ['Rabatt', '-5,00'], ['Rechnung gesamt', '45,00']], 45],
    ['a points reduction above the sum and a tip', [['Punkte-Rabatt', '-3,00'], ['Summe', '47,00'], ['Trinkgeld', '2,00'], ['Gesamt EUR', '49,00']], 49],
    ['a Payback reduction', [['Summe', '50,00'], ['Payback Rabatt', '-5,00'], ['Gesamt EUR', '45,00']], 45],
    ['VAT rate sums under a voucher', [['Gesamt', '50,00'], ['Gutschein', '-10,00'], ['EC-Karte', '40,00'], ['Summe A inkl. 19% MwSt', '25,00'], ['Summe B inkl. 7% MwSt', '25,00']], 50],
  ])('takes the final total with %s', (_case, rows, final) => {
    expect(read(['ACME Store', ...GOODS, ...rows]).total).toBe(final);
  });

  it.each(['Restgeld', 'Herausgabe', 'Vuelto', 'Växel', 'Byttepenge', 'Vráceno'])(
    'does not take the change, "%s", for one of the goods',
    word => {
      const rows: [string, string][] = [['Summe EUR', '50,00'], ['Zahlbetrag', '60,00'], [word, '10,00'], ['MwSt', '7,98']];

      expect(read(['ACME Store', ...GOODS, ...rows]).total).toBe(50);
    },
  );
});
