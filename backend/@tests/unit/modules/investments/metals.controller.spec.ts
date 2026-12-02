import { MetalsController } from '@/modules/investments/metals.controller';

describe('MetalsController refresh-prices', () => {
  it('answers how many lots got no price, as the stock refresh does (#696)', async () => {
    const metalsService = { refreshPrices: vi.fn(async () => ({ updated: 1, asked: 3 })) };
    const controller = new MetalsController(metalsService as never);

    await expect(
      controller.refreshPrices({ id: 'user-1' } as never, 'ws-1'),
    ).resolves.toEqual({ updated: 1, failed: 2 });
    expect(metalsService.refreshPrices).toHaveBeenCalledWith('user-1', 'ws-1');
  });
});
