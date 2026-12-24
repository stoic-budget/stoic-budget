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

  it('takes a final total after a running total on page 1 for the same receipt', () => {
    expect(startsAnotherReceipt(`${ACME}\nTOTAL 40.00 USD`, 'Gift wrap 5.00\nTOTAL 45.00 USD')).toBe(false);
  });
});
