import { UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CreditNotesService } from '../../../../src/modules/invoices/credit-notes.service';
import { LedgerPostingError } from '../../../../src/modules/ledger/ledger-posting.service';

vi.mock('../../../../src/modules/invoices/invoice-pricing', async importOriginal => ({
  ...(await importOriginal<object>()),
  priceEach: vi.fn(async () => [{ netMinor: 1000, taxMinor: 0, categoryId: null }]),
  totalsOf: vi.fn(() => ({ total: 10, subtotal: 10, taxAmount: 0 })),
  documentLines: vi.fn(),
}));

describe('a credit note posted to the ledger in a currency with no rate', () => {
  it('is a 422 naming the currencies, not a server error', async () => {
    const manager = { getRepository: () => ({ save: async (x: unknown) => x, create: (x: unknown) => x }) };
    const service = Object.create(CreditNotesService.prototype) as Record<string, unknown>;
    service.payables = { inPaymentTransaction: (work: (m: unknown) => unknown) => work(manager) };
    service.ledgerPostingService = {
      postCreditNote: vi.fn().mockRejectedValue(
        new LedgerPostingError('FX_RATE_MISSING', 'no rate', { from: 'XTS', to: 'EUR', date: '2026-01-01' }),
      ),
    };
    service.resolveApplications = async () => [
      { invoice: { clientId: 'c', currency: 'XTS', pricesIncludeTax: false, pricingVersion: 1, id: 'i' } },
    ];
    service.nextCreditNoteNumber = async () => 'CN-1';
    service.copyLines = async () => [{ lines: [{}], application: { invoice: { id: 'i' } } }];
    service.reduceReceivable = async () => undefined;

    const error = await (service as never as { create: (...a: unknown[]) => Promise<unknown> })
      .create('ws-1', 'user-1', {})
      .catch(caught => caught);

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect((error as UnprocessableEntityException).getResponse()).toMatchObject({
      code: 'LEDGER_FX_RATE_MISSING',
      params: { from: 'XTS', to: 'EUR' },
    });
  });
});
