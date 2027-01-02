import { BadRequestException } from '@nestjs/common';
import { ReceiptSplitService } from '../../../../src/modules/receipts/services/receipt-split.service';

const receipt = {
  id: 'r1',
  workspaceId: 'w1',
  transactionId: 't1',
  parsedData: {
    vendor: 'Target',
    lineItems: [
      { description: 'Milk', amount: 4 },
      { description: 'Shampoo', amount: 6 },
    ],
  },
};

function setup(
  transaction: Record<string, unknown> = {},
  workspaceCurrency = 'EUR',
  paidBack = false,
) {
  const receiptRepository = {
    findOne: vi.fn(async () => receipt),
    update: vi.fn(async () => undefined),
  };
  const transactionRepository = {
    findOne: vi.fn(async () => ({
      id: 't1',
      amount: 11,
      currency: 'EUR',
      categoryId: null,
      splitGroupId: null,
      ...transaction,
    })),
    exists: vi.fn(async () => paidBack),
  };
  const categoryRepository = {
    find: vi.fn(async () => [
      { id: 'food', name: 'Food', isEnabled: true },
      { id: 'home', name: 'Household', isEnabled: true },
    ]),
  };
  const categoryService = {
    matchByKeywords: vi.fn(() => null),
  };
  const transactionsService = { split: vi.fn(async () => []) };
  const service = new ReceiptSplitService(
    receiptRepository as any,
    transactionRepository as any,
    categoryRepository as any,
    categoryService as any,
    transactionsService as any,
    { resolve: vi.fn(async () => workspaceCurrency) } as any,
  );
  return { service, categoryService, transactionsService, receiptRepository };
}

describe('ReceiptSplitService', () => {
  it("splits a row with no currency in the workspace's digits", async () => {
    const { service, transactionsService } = setup({ amount: 1001, currency: '' }, 'JPY');

    await service.apply('r1', 'w1', 'u1', [
      { description: 'Milk', amount: 4, categoryId: 'food' },
      { description: 'Shampoo', amount: 6, categoryId: 'home' },
    ]);

    const parts = (transactionsService.split.mock.calls[0] as any[])[3].parts;
    expect(parts.map((part: any) => part.amount)).toEqual([601, 400]);
  });

  it('offers no split while money paid back is linked to the row', async () => {
    const byLine = (paidBack: boolean) => {
      const built = setup({}, 'EUR', paidBack);
      built.categoryService.matchByKeywords.mockImplementation(((text: string) =>
        text === 'Milk' ? { id: 'food' } : { id: 'home' }) as any);
      return built.service;
    };

    expect((await byLine(false).suggest('r1', 'w1')).splittable).toBe(true);
    expect((await byLine(true).suggest('r1', 'w1')).splittable).toBe(false);
  });

  it('offers no split by lines read off a photo that nobody confirmed', async () => {
    const { service, receiptRepository } = setup();
    const { lineItems, ...parsedData } = receipt.parsedData;
    receiptRepository.findOne.mockResolvedValue({
      ...receipt,
      parsedData: { ...parsedData, lineItems: [], draftLineItems: lineItems },
    } as never);

    await expect(service.suggest('r1', 'w1')).rejects.toThrow(
      'The receipt needs at least two line items',
    );
  });

  it('says a split transaction is split', async () => {
    const { service } = setup({ splitGroupId: 'g1' });

    const suggestion = await service.suggest('r1', 'w1');

    expect(suggestion.alreadySplit).toBe(true);
    expect(suggestion.parts).toEqual([]);
  });

  it('applies the categories the user settled on, not the suggested ones', async () => {
    const { service, transactionsService, receiptRepository } = setup();

    await service.apply('r1', 'w1', 'u1', [
      { description: 'Milk', amount: 4, categoryId: 'food' },
      { description: 'Shampoo', amount: 6, categoryId: 'home' },
    ]);

    const parts = (transactionsService.split.mock.calls[0] as any[])[3].parts;
    expect(parts.map((part: any) => [part.categoryId, part.amount])).toEqual([
      ['home', 6.6],
      ['food', 4.4],
    ]);
    // The reviewed categories are remembered on the receipt's lines.
    expect(receiptRepository.update).toHaveBeenCalled();
  });

  it('refuses a preview whose lines are not the receipt lines', async () => {
    const { service, transactionsService } = setup();

    await expect(
      service.apply('r1', 'w1', 'u1', [
        { description: 'Milk', amount: 5, categoryId: 'food' },
        { description: 'Shampoo', amount: 6, categoryId: 'home' },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transactionsService.split).not.toHaveBeenCalled();
  });

  it('refuses a category from outside the workspace', async () => {
    const { service } = setup();

    await expect(
      service.apply('r1', 'w1', 'u1', [
        { description: 'Milk', amount: 4, categoryId: 'food' },
        { description: 'Shampoo', amount: 6, categoryId: 'someone-elses' },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to split a transaction twice', async () => {
    const { service } = setup({ splitGroupId: 'g1' });

    await expect(service.apply('r1', 'w1', 'u1')).rejects.toThrow('already split');
  });
});
