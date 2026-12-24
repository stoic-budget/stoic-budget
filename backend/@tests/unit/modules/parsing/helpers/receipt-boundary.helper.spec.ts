import { startsAnotherReceipt } from '@/modules/parsing/helpers/receipt-boundary.helper';

const ACME = 'ACME Store\n18.11.2026\nWireless Buds 40.00';

describe('startsAnotherReceipt', () => {
  it('sees another receipt in a page with a date of its own', () => {
    expect(startsAnotherReceipt(ACME, 'Example Cafe\n19.11.2026\nCoffee 4.50\nTOTAL 4.50')).toBe(true);
  });

  it('sees another receipt in a page that opens with a name and has a total, after a page with one', () => {
    expect(
      startsAnotherReceipt(`${ACME}\nTOTAL 40.00 USD`, 'Example Cafe\nCoffee 4.50\nTOTAL 4.50 USD'),
    ).toBe(true);
  });

  it.each([
    ['the rest of the items and the total', 'Gift wrap 5.00\nTOTAL 55.00 USD'],
    ['the same date again', 'Gift wrap 5.00\n18.11.2026\nTOTAL 55.00 USD'],
    ['a closing note', 'Thank you for shopping\nPage 3'],
    ['a blank page', ''],
  ])('takes a page with %s for the same receipt', (_case, page) => {
    expect(startsAnotherReceipt(ACME, page)).toBe(false);
  });

  it('sees another receipt by what was read so far, not only page 1', () => {
    const readSoFar = `${ACME}\nGift wrap 5.00\nTOTAL 55.00 USD`;
    expect(startsAnotherReceipt(readSoFar, 'Example Cafe\n18.11.2026\nTOTAL 4.50 USD')).toBe(true);
    expect(startsAnotherReceipt(readSoFar, 'Example Cafe\nTOTAL 4.50 USD')).toBe(true);
  });

  it.each([
    ['the shop name printed again', 'acme store\nGift wrap 5.00\nTOTAL 45.00 USD'],
    ['a return-by date', 'Gift wrap 5.00\nTOTAL 55.00 USD\nReturn by 18.12.2026'],
  ])('takes a page with %s for the same receipt', (_case, page) => {
    expect(startsAnotherReceipt(`${ACME}\nTOTAL 40.00 USD`, page)).toBe(false);
  });

  it.each([
    ['the same date', 'ACME Store\n18.11.2026\nCoffee 4.50\nTOTAL 4.50 USD'],
    ['no date', 'ACME Store\nCoffee 4.50\nTOTAL 4.50 USD'],
  ])('sees a second receipt from the same shop, with %s, by its items making its own total', (_case, page) => {
    expect(startsAnotherReceipt(`${ACME}\nTOTAL 40.00 USD`, page)).toBe(true);
  });

  it('sees another receipt when a repeated shop name comes with figures that add up to neither', () => {
    expect(startsAnotherReceipt(`${ACME}\nTOTAL 40.00 USD`, 'ACME Store\nCoffee 4.50\nTOTAL 9.99 USD')).toBe(true);
  });

  it.each([
    ['Description Qty Total', 'Wireless Buds 1 40.00'],
    ['Qty Description Total', '1 Wireless Buds 40.00'],
  ])('does not take the column header "%s" for a total', (header, item) => {
    const page1 = `ACME Store\n${header}\n${item}`;
    expect(startsAnotherReceipt(page1, 'Accessories\nGift wrap 5.00\nTOTAL 55.00 USD')).toBe(false);
  });

  it('counts a total whose figure is on the next line', () => {
    expect(
      startsAnotherReceipt(`${ACME}\nTOTAL\n40.00 USD`, 'Example Cafe\nCoffee 4.50\nTOTAL\n4.50'),
    ).toBe(true);
  });

  it('takes the same US date written two ways for the same day', () => {
    expect(
      startsAnotherReceipt('ACME Store\n11/05/2026\nWireless Buds 40.00', 'Gift wrap 5.00\nNov 5, 2026\nTOTAL 55.00 USD'),
    ).toBe(false);
  });

  it('takes a final total after a running total on page 1 for the same receipt', () => {
    expect(startsAnotherReceipt(`${ACME}\nTOTAL 40.00 USD`, 'Gift wrap 5.00\nTOTAL 45.00 USD')).toBe(false);
  });
});
