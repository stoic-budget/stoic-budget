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

  describe('a page that repeats the shop name, after a page with a total', () => {
    const SECOND = 'ACME Store\n18.11.2026\nCoffee 4.50\nTOTAL 4.50 USD';

    it.each([
      ['no item lines (a card slip)', 'ACME Store\n18.11.2026\nTOTAL 40.00 USD'],
      ['the price alone on the next line', 'ACME Store\n18.11.2026\nWireless Buds\n40.00\nTOTAL 40.00 USD'],
      ['the same item as the second', 'ACME Store\n18.11.2026\nCoffee 4.50\nCake 3.00\nTOTAL 7.50 USD'],
    ])('is a receipt of its own when its items make its total, after one with %s', (_case, page1) => {
      expect(startsAnotherReceipt(page1, SECOND)).toBe(true);
    });

    it.each([
      ['tax on top', 'ACME Store\nCoffee 4.00\nTax 0.50\nTOTAL 4.50 USD'],
      ['the same item bought twice', 'ACME Store\n18.11.2026\nCoffee 4.50\nTOTAL 4.50 USD'],
    ])('is a receipt of its own with %s', (_case, page2) => {
      expect(startsAnotherReceipt('ACME Store\n18.11.2026\nCoffee 4.50\nTOTAL 4.50 USD', page2)).toBe(true);
    });

    const RUNNING = 'ACME Store\n12 Main Street\n18.11.2026 14:32\nWireless Buds 40.00\nCharging Case 10.00\nTOTAL 50.00 USD';

    it.each([
      ['the rest of the items', 'ACME Store\nGift wrap 5.00\nTOTAL 55.00 USD'],
      ['the address printed again', 'ACME Store\n12 Main Street\nGift wrap 5.00\nTOTAL 55.00 USD'],
      ['tax on top', 'ACME Store\nGift wrap 5.00\nSales tax 5.50\nTOTAL 60.50 USD'],
      ['a taxi, which is no tax', 'ACME Store\nTaxi voucher 5.00\nTOTAL 55.00 USD'],
    ])('goes on with the receipt when its total is the earlier items plus %s', (_case, page2) => {
      expect(startsAnotherReceipt(RUNNING, page2)).toBe(false);
    });

    it('reads whole prices when the total has no cents (yen)', () => {
      const page1 = 'ACME Store\nWireless Buds 4000\nCharging Case 1000\nTOTAL ¥5000';
      expect(startsAnotherReceipt(page1, 'ACME Store\nGift wrap 500\nTOTAL ¥5500')).toBe(false);
      expect(startsAnotherReceipt(page1, 'ACME Store\nCoffee 450\nTOTAL ¥450')).toBe(true);
    });

    it('goes on with the receipt when the prices stand alone on their lines', () => {
      const page1 = 'ACME Store\nWireless Buds\n40.00\nCharging Case\n10.00\nTOTAL 50.00 USD';
      expect(startsAnotherReceipt(page1, 'ACME Store\nGift wrap\n5.00\nTOTAL 55.00 USD')).toBe(false);
    });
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
