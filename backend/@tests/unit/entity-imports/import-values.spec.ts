import {
  detectDateOrder,
  importPeriod,
  parseImportDate,
  parseImportNumber,
  statedCurrency,
} from '../../../src/modules/entity-imports/helpers/import-values';

describe('detectDateOrder', () => {
  it('settles the order from one value that reads only one way', () => {
    expect(detectDateOrder(['01/02/2026', '13/02/2026'])).toBe('dmy');
    expect(detectDateOrder(['01/02/2026', '02/13/2026'])).toBe('mdy');
  });

  it('gives null when every value reads both ways, or both kinds occur', () => {
    expect(detectDateOrder(['01/02/2026', '03/04/26'])).toBeNull();
    expect(detectDateOrder(['13/02/2026', '02/13/2026'])).toBeNull();
    expect(detectDateOrder(['2026-02-13', 'not a date'])).toBeNull();
  });
});

describe('parseImportDate with a known order', () => {
  it('reads numeric dates in that order, two-digit years as recent', () => {
    expect(parseImportDate('03/04/2026', 'mdy')).toBe('2026-03-04');
    expect(parseImportDate('03/04/2026', 'dmy')).toBe('2026-04-03');
    expect(parseImportDate('03.04.26', 'dmy')).toBe('2026-04-03');
  });

  it('refuses a day the month does not have instead of rolling it over', () => {
    expect(parseImportDate('02/31/2026', 'mdy')).toBeNull();
  });

  it('leaves ISO dates alone', () => {
    expect(parseImportDate('2026-12-31', 'mdy')).toBe('2026-12-31');
  });
});

describe('importPeriod', () => {
  it('is null without either end, keeps a lone end and swaps reversed ends', () => {
    expect(importPeriod(undefined)).toBeNull();
    expect(importPeriod({ dateFrom: null, dateTo: '' })).toBeNull();
    expect(importPeriod({ dateFrom: '2026-03-03' })).toEqual({ from: '2026-03-03', to: null });
    expect(importPeriod({ dateFrom: '2026-04-17', dateTo: '2026-03-03' })).toEqual({
      from: '2026-03-03',
      to: '2026-04-17',
    });
  });
});

describe('parseImportNumber and statedCurrency with currency symbols (#1732, #1736)', () => {
  const unknown = (detail: string) => ({ reason: 'unknown_currency', detail });
  const two = (detail: string) => ({ reason: 'two_currencies', detail });

  it.each([
    ['-$40.00', 'CAD', -40, 'CAD'],
    ['$2,000.00', 'AUD', 2000, 'AUD'],
    ['$40', 'MXN', 40, 'MXN'],
    ['¥1,200', 'CNY', 1200, 'CNY'],
    ['-¥88', 'JPY', -88, 'JPY'],
    ['＄40', 'CAD', 40, 'CAD'],
    ['￥1,200', 'CNY', 1200, 'CNY'],
  ])('"%s" with %s preferred reads %d %s: the sign fits that currency', (cell, preferred, value, currency) => {
    expect(parseImportNumber(cell, preferred)).toEqual({ value, currency });
  });

  it.each([
    ['-$40.00', 'EUR', -40, 'USD'],
    ['$40', undefined, 40, 'USD'],
    ['¥1,200', 'USD', 1200, 'JPY'],
    ['￥1,200', 'EUR', 1200, 'JPY'],
  ])('"%s" with %s preferred reads %d %s, as before: the sign does not fit it', (cell, preferred, value, currency) => {
    expect(parseImportNumber(cell, preferred)).toEqual({ value, currency });
  });

  it.each(['-$40.00', '¥1,200', 'Coffee $40', '$4.50 Coffee', '$40 all', 'C$40', 'B$40'])(
    '"%s" states no currency on a re-import: the sign alone is several',
    cell => {
      expect(statedCurrency('', cell)).toBeNull();
    },
  );

  it.each([
    ['US$40', 'USD'],
    ['-US$40', 'USD'],
    ['us$40', 'USD'],
    ['U.S.$40', 'USD'],
    ['$US 40', 'USD'],
    ['USD$40', 'USD'],
    ['CA$40', 'CAD'],
    ['Can$40', 'CAD'],
    ['CDN$40', 'CAD'],
    ['A$40', 'AUD'],
    ['AU$40', 'AUD'],
    ['AUD$40', 'AUD'],
    ['NZ$40', 'NZD'],
    ['HK$40', 'HKD'],
    ['S$40', 'SGD'],
    ['SG$40', 'SGD'],
    ['R$ 40', 'BRL'],
    ['MX$40', 'MXN'],
    ['Mex$40', 'MXN'],
    ['NT$40', 'TWD'],
    ['RD$40', 'DOP'],
    ['J$40', 'JMD'],
    ['TT$40', 'TTD'],
    ['EC$40', 'XCD'],
    ['BZ$40', 'BZD'],
    ['N$40', 'NAD'],
    ['Bds$40', 'BBD'],
    ['FJ$40', 'FJD'],
    ['usd$40', 'USD'],
    ['CN¥40', 'CNY'],
    ['JP¥40', 'JPY'],
  ])('"%s" glued names %s whatever currency is preferred', (cell, currency) => {
    expect(parseImportNumber(cell, 'CAD')).toEqual({ value: cell.startsWith('-') ? -40 : 40, currency });
    expect(statedCurrency('', cell)).toBe(currency);
  });

  it.each([
    ['US $40', 'USD'],
    ['U.S. $40', 'USD'],
    ['US  $40', 'USD'],
    ['EUR $40', 'EUR'],
    ['$40 EUR', 'EUR'],
    ['$40USD', 'USD'],
    ['$40 CAD', 'CAD'],
    ['$40 US', 'USD'],
    ['$40 CDN', 'CAD'],
    ['¥40 USD', 'USD'],
  ])('"%s" names %s with a code or prefix in capitals beside the sign', (cell, currency) => {
    expect(parseImportNumber(cell, 'CAD')).toEqual({ value: 40, currency });
    expect(statedCurrency('', cell)).toBe(currency);
  });

  it.each([
    ['US$40 USD', 'USD'],
    ['€40 EUR', 'EUR'],
    ['C$40 CAD', 'CAD'],
    ['$40 CAD', 'CAD'],
  ])('"%s" names %s twice, which is one currency', (cell, currency) => {
    expect(parseImportNumber(cell, 'EUR')).toEqual({ value: 40, currency });
  });

  it.each([
    '$40 all',
    '$40 top',
    '$40 bob',
    'Coffee $40',
    '$4.50 Coffee',
    '$40 xyz',
    'Plan B $40',
    'Vitamin C $40',
    'Grade A $40',
    'Size S $40',
    '$5 cup',
    'cop $40',
    'eur $40',
  ])(
    '"%s" is a plain "$": lower-case or unknown words beside it are notes',
    cell => {
      expect(parseImportNumber(cell, 'CAD').currency).toBe('CAD');
      expect(parseImportNumber(cell, 'EUR').currency).toBe('USD');
      expect(parseImportNumber(cell, 'EUR').problem).toBeUndefined();
      expect(statedCurrency('', cell)).toBeNull();
    },
  );

  it.each([
    ['AUS$40', 'AUS$'],
    ['XY$40', 'XY$'],
    ['$XY40', '$XY'],
    ['X$Y 40', 'X$Y'],
    ['G$40', 'G$'],
  ])('"%s" refuses letters glued to the sign that it does not know, naming "%s"', (cell, detail) => {
    expect(parseImportNumber(cell, 'CAD')).toMatchObject({ value: 40, problem: unknown(detail) });
    expect(statedCurrency('', cell)).toBeNull();
  });

  it.each([
    ['C $40', 'C $'],
    ['A $40', 'A $'],
    ['-S $40', 'S $'],
    ['R $ 40,00', 'R $'],
    ['J  $40', 'J  $'],
  ])('"%s" refuses a one-letter prefix set apart from the sign, naming "%s"', (cell, detail) => {
    for (const preferred of ['CAD', 'AUD', 'EUR']) {
      expect(parseImportNumber(cell, preferred)).toMatchObject({ problem: unknown(detail) });
    }
    expect(statedCurrency('', cell)).toBeNull();
  });

  it.each([
    ['$40 usd', 'USD'],
    ['$40 Usd', 'USD'],
    ['us $40', 'USD'],
    ['usd $40', 'USD'],
    ['$ 40 usd', 'USD'],
    ['$40 cad', 'CAD'],
    ['cad $40', 'CAD'],
    ['$40 aud', 'AUD'],
    ['$40 jmd', 'JMD'],
    ['$usd40', 'USD'],
    ['¥40 cny', 'CNY'],
    ['¥40 jpy', 'JPY'],
  ])('"%s" names %s with a lower-case code that the sign stands for', (cell, currency) => {
    for (const preferred of ['CAD', 'AUD', 'EUR']) {
      expect(parseImportNumber(cell, preferred)).toEqual({ value: 40, currency });
    }
    expect(statedCurrency('', cell)).toBe(currency);
  });

  it.each([
    ['U$S 40', 40],
    ['U$S 1.500,00', 1500],
    ['U$D 40', 40],
    ['u$s 40', 40],
  ])('"%s" is US dollars, as written in Uruguay and Argentina', (cell, value) => {
    expect(parseImportNumber(cell, 'CAD')).toEqual({ value, currency: 'USD' });
    expect(statedCurrency('', cell)).toBe('USD');
  });

  it.each([
    ['US$40 CAD', 'US$ / CAD'],
    ['CAD$40 USD', 'CAD$ / USD'],
    ['€40 USD', '€ / USD'],
    ['C$40 USD', 'C$ / USD'],
    ['£40 €', '£ / €'],
    ['40 usd eur', 'usd / eur'],
    ['40 USD eur', 'USD / eur'],
  ])('"%s" names two currencies and is refused, naming them', (cell, detail) => {
    expect(parseImportNumber(cell, 'CAD')).toMatchObject({ problem: two(detail) });
    expect(statedCurrency('', cell)).toBeNull();
  });

  it.each([
    ['C$40', 'NIO', 'NIO'],
    ['C$40', 'CAD', 'CAD'],
    ['C$40', 'EUR', 'CAD'],
    ['B$40', 'BSD', 'BSD'],
    ['B$40', 'EUR', 'BND'],
    ['C$40 CAD', 'NIO', 'CAD'],
  ])('"%s" with %s preferred reads %s', (cell, preferred, currency) => {
    expect(parseImportNumber(cell, preferred)).toEqual({ value: 40, currency });
  });

  it.each([
    ['40 kr', 40],
    ['Fr. 25.50', 25.5],
  ])('"%s" reads %d and states no currency: "kr" and "Fr" are several', (cell, value) => {
    expect(parseImportNumber(cell, 'EUR')).toEqual({ value, currency: null });
    expect(statedCurrency('', cell)).toBeNull();
  });

  it.each([
    ['₪ 75.00', 75, 'ILS'],
    ['-₪12.50', -12.5, 'ILS'],
    ['₴-12.50', -12.5, 'UAH'],
    ['₺-5', -5, 'TRY'],
    ['₹1,500.00', 1500, 'INR'],
    ['₩15,000', 15000, 'KRW'],
    ['₫50,000', 50000, 'VND'],
    ['₦2,500', 2500, 'NGN'],
    ['₱99.50', 99.5, 'PHP'],
    ['12,50 zł', 12.5, 'PLN'],
    ['₾30', 30, 'GEL'],
    ['₼45', 45, 'AZN'],
    ['฿120', 120, 'THB'],
    ['-€4.50', -4.5, 'EUR'],
    ['1 500,50 ₸', 1500.5, 'KZT'],
    ['£10', 10, 'GBP'],
    ['₽100', 100, 'RUB'],
  ])('"%s" reads %d in the one currency its symbol names, %s', (cell, value, currency) => {
    expect(parseImportNumber(cell, 'CAD')).toEqual({ value, currency });
    expect(statedCurrency('', cell)).toBe(currency);
  });

  it.each([
    ['40 lei', 'RON'],
    ['40 LEI', 'RON'],
    ['RMB 40', 'CNY'],
    ['40 NIS', 'ILS'],
    ['40 RUR', 'RUB'],
    ['120 eur', 'EUR'],
    ['1.500,00 RON', 'RON'],
  ])('"%s" names %s with a code or a common word', (cell, currency) => {
    expect(parseImportNumber(cell, 'EUR')).toMatchObject({ currency });
    expect(statedCurrency('', cell)).toBe(currency);
  });

  it.each([
    ['40 din', 'din'],
    ['din 40', 'din'],
    ['40 ABC', 'ABC'],
    ['40 CDN', 'CDN'],
  ])('"%s" stands alone with "%s", a word that names no currency, and is refused', (cell, detail) => {
    expect(parseImportNumber(cell, 'EUR')).toEqual({ value: 40, currency: null, problem: unknown(detail) });
    expect(statedCurrency('', cell)).toBeNull();
  });

  it.each(['40 din', 'Tea 3.00', '500 per', 'AUS$40', 'US$40 CAD'])('"%s" is no problem when the currency column states the currency', cell => {
    expect(parseImportNumber(cell, 'EUR', 'usd').problem).toBeUndefined();
  });

  it.each([
    ['€40 net', 'EUR'],
    ['£12 fee', 'GBP'],
    ['40 EUR fee', 'EUR'],
    ['USD 40 (est)', 'USD'],
    ['$9.99/mon', 'USD'],
    ['40 EUR/mth', 'EUR'],
    ['$40 GST', 'USD'],
    ['40,00 € TTC', 'EUR'],
    ['40 USD net', 'USD'],
  ])('"%s" keeps a note beside a stated currency, %s, as before', (cell, currency) => {
    expect(parseImportNumber(cell, 'EUR')).toMatchObject({ currency });
    expect(parseImportNumber(cell, 'EUR').problem).toBeUndefined();
  });

  it.each([
    ['40 USD all', 'USD'],
    ['40 EUR all-in', 'EUR'],
    ['40 USD net of all fees', 'USD'],
    ['40 all', 'ALL'],
    ['all 40', 'ALL'],
    ['40 usd', 'USD'],
    ['40 usd net', 'USD'],
    ['net 40 eur', 'EUR'],
    ['40.00 cad incl tax', 'CAD'],
    ['40 pen', 'PEN'],
    ['40 USD all', 'USD'],
    ['40 eur per cup', 'EUR'],
  ])('"%s" in a cell with no sign names %s: a lower-case code counts set apart by spaces, an English word only alone', (cell, currency) => {
    expect(parseImportNumber(cell, 'EUR')).toEqual({ value: 40, currency });
    expect(statedCurrency('', cell)).toBe(currency);
  });

  it.each([
    ['29 all-in', 29],
    ['10 top-up', 10],
    ['40/cup', 40],
    ['40 (all in)', 40],
    ['40all', 40],
    ['3kgs', 3],
    ['Paid 40 for all', 40],
    ['40usd', 40],
    ['40 (usd)', 40],
    ['40 per cup', 40],
    ['top up 40', 40],
    ['40 to try', 40],
    ['40 dinar', 40],
    ['40 euro', 40],
  ])('"%s" in a cell with no sign states no currency and takes the fallback, as on main', (cell, value) => {
    expect(parseImportNumber(cell, 'EUR')).toEqual({ value, currency: null });
    expect(statedCurrency('', cell)).toBeNull();
  });

  it.each(['40net', '40 (net)', '40 net.', '40/day', '9.99/mon', '40 tax-free', '40 incl VAT'])(
    '"%s" carries a note, not a currency: it takes the fallback as before',
    cell => {
      expect(parseImportNumber(cell, 'EUR')).toMatchObject({ currency: null });
      expect(parseImportNumber(cell, 'EUR').problem).toBeUndefined();
    },
  );

  it('reports no word for a cell without a figure: that cell is unreadable for itself', () => {
    expect(parseImportNumber('tbd', 'EUR')).toEqual({ value: null, currency: null });
  });

  // The figure, not only the currency: a word may not hide the minus, the brackets or a dot.
  it.each([
    ['usd -40.00', -40],
    ['(40.00) usd', -40],
    ['40.00- eur', -40],
    ['lei -40', -40],
    ['LEI -40', -40],
    ['(40.00) lei', -40],
    ['RMB -40', -40],
    ['NIS -40.00', -40],
    ['cad -$40', -40],
    ['net -40', -40],
    ['1e3 usd', 1000],
    ['-40.00 zł.', -40],
    ['100,00 zł.', 100],
    ['29,99 zł.', 29.99],
    ['zł.40', 40],
    ['40zł.', 40],
  ])('"%s" reads %d', (cell, value) => {
    expect(parseImportNumber(cell, 'EUR').value).toBe(value);
  });

  it.each(['$40 TOP UP', '$40 ALL', '40$ ALL'])(
    '"%s" keeps the capital word as a note: "$" is never that currency',
    cell => {
      expect(parseImportNumber(cell, 'CAD')).toEqual({ value: 40, currency: 'CAD' });
      expect(statedCurrency('', cell)).toBeNull();
    },
  );

  it.each([
    ['$40.000 COP', 'COP'],
    ['$5 CUP', 'CUP'],
  ])('"%s" names %s: "$" is that currency too', (cell, currency) => {
    expect(statedCurrency('', cell)).toBe(currency);
  });

  it('lets the currency column win over the amount', () => {
    expect(statedCurrency('usd', '₪ 75.00')).toBe('USD');
  });
});
