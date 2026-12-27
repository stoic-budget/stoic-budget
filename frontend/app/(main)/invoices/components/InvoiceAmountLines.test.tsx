// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    detail: {
      amountCredited: { value: 'Credited' },
      amountPaid: { value: 'Paid' },
      amountDue: { value: 'Amount due' },
      amountOwedBack: { value: 'Owed back to the client' },
      receivedUnderTotal: { value: '{amount} less than the total was received' },
      receivedOverTotal: { value: '{amount} more than the total was received' },
      settledUnderTotal: { value: '{amount} less than the total was paid and credited' },
      settledOverTotal: { value: '{amount} more than the total was paid and credited' },
    },
  }),
}));

import { InvoiceSettlementLines } from './InvoiceAmountLines';

/** A €246 invoice with what came off it, as the server answers it. */
function lines(amounts: Record<string, number | string>) {
  render(
    <InvoiceSettlementLines
      invoice={{ total: '246.00', status: 'paid', amountDue: 0, amountOwedBack: 0, ...amounts }}
      currency="EUR"
      locale="en"
    />,
  );
  return document.body.textContent ?? '';
}

// A paid invoice whose receivable was edited away from the total: the owner's page names the
// difference, neutrally, so total − paid − credited still adds up (#1749).
describe('InvoiceSettlementLines, a paid invoice that did not settle at its total', () => {
  afterEach(cleanup);

  it.each([
    { amounts: { amountPaid: 240 }, gap: '€6.00 less than the total was received' },
    { amounts: { amountPaid: 300 }, gap: '€54.00 more than the total was received' },
    {
      amounts: { amountPaid: 190, amountCredited: 50 },
      gap: '€6.00 less than the total was paid and credited',
    },
    {
      amounts: { amountPaid: 300, amountCredited: 10, amountOwedBack: 10 },
      gap: '€64.00 more than the total was paid and credited',
    },
  ])('says "$gap"', ({ amounts, gap }) => {
    expect(lines(amounts)).toContain(gap);
  });

  it.each([
    { name: 'paid at its total', amounts: { amountPaid: 246 } },
    { name: 'paid, then credited: the owed back says it', amounts: { amountPaid: 240, amountCredited: 50, amountOwedBack: 44 } },
    { name: 'part paid, still open', amounts: { status: 'partially_paid', amountPaid: 100, amountDue: 146 } },
    { name: 'less than half a cent apart', amounts: { amountPaid: 245.996 } },
  ])('names no difference when $name', ({ amounts }) => {
    expect(lines(amounts)).not.toMatch(/than the total/);
  });
});
