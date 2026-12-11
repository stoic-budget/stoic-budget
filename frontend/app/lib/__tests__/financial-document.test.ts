import { describe, expect, it } from 'vitest';

import {
  normalizeReceiptLineItems,
} from '../financial-document';

describe('financial document helpers', () => {
  it('does not pass the total off as a line item when the receipt has none', () => {
    expect(
      normalizeReceiptLineItems({
        amount: 12000,
        vendor: 'Acme Inc',
      }),
    ).toEqual([]);
  });

  it('uses explicit line items when parser returned them', () => {
    expect(
      normalizeReceiptLineItems({
        amount: 12000,
        lineItems: [
          { description: 'Service fee', amount: 10000 },
          { description: 'Tax', amount: 2000 },
        ],
      }),
    ).toEqual([
      { description: 'Service fee', amount: 10000 },
      { description: 'Tax', amount: 2000 },
    ]);
  });
});
