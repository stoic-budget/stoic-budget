import { isPageNumberLine, purchaseLines } from '@/modules/parsing/helpers/page-number-line.helper';

describe('page-number-line.helper', () => {
  it.each([
    'Page 1 of 2',
    'page 3',
    'PAGE 2/3',
    'Page lofl',
    'Page I of 2',
    'Seite 2 von 3',
    'S. 1 von 2',
    'Página 1 de 2',
    'Pagina 2 di 4',
    'Страница 1 из 2',
    'Стр. 2',
    'Strona 1 z 2',
    'Sida 1 av 2',
    'Sivu 2',
    'Page2',
    'Page l',
  ])('knows "%s" for a page number', line => {
    expect(isPageNumberLine(line)).toBe(true);
  });

  it.each([
    'Gift wrap 5.00',
    'TOTAL 55.00 USD',
    'Page Turner Books',
    'Side salad 4.50',
    'Pages 12.00',
    'Seite',
    // A name that looks like "Page" plus a misread "1".
    'Pagel',
    'Seitel',
  ])('leaves "%s" alone', line => {
    expect(isPageNumberLine(line)).toBe(false);
  });

  it('gives the lines of a purchase without blanks and page footers', () => {
    expect(purchaseLines('ACME Store\n\n  Wireless Buds 40.00 \nPage 1 of 2\nTOTAL 40.00')).toEqual([
      'ACME Store',
      'Wireless Buds 40.00',
      'TOTAL 40.00',
    ]);
  });
});
