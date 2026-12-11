import type { Wallet } from '@/entities/wallet.entity';
import { walletLedgers } from '@/modules/wallets/wallet-ledger';
import { WalletsService } from '@/modules/wallets/wallets.service';

vi.mock('@/modules/wallets/wallet-ledger', async importOriginal => ({
  ...(await importOriginal<typeof import('@/modules/wallets/wallet-ledger')>()),
  walletLedgers: vi.fn(),
}));

/** A service over one account of `currency` that moved once, on 5 March. */
const serviceFor = (currency: string, initialBalance: number, net: number) => {
  const wallet = {
    id: 'wallet-1',
    name: 'Member One cash',
    type: 'cash',
    currency,
    initialBalance,
    balance: initialBalance + net,
    isActive: true,
  };
  vi.mocked(walletLedgers).mockResolvedValue(
    new Map([
      [
        wallet.id,
        { days: [{ date: '2026-03-05', net }], net, count: 1, lastDate: '2026-03-05', unconverted: [] },
      ],
    ]),
  );
  const service = new WalletsService(
    {} as never,
    {} as never,
    // No rows booked to no account, no bank without one.
    { query: vi.fn(async () => []) } as never,
    {} as never,
    { resolve: vi.fn(async () => currency) } as never,
    {} as never,
  );
  vi.spyOn(service, 'findOne').mockResolvedValue(wallet as unknown as Wallet);
  vi.spyOn(service, 'findAll').mockResolvedValue([wallet as unknown as Wallet]);
  vi.spyOn(service, 'list').mockResolvedValue([wallet as never]);
  return service;
};

describe('wallet figures in the digits of their currency', () => {
  it.each([
    ['KWD', 10.125, 0.001, 10.126],
    ['USD', 10.12, 0.01, 10.13],
    // A tie rounds half away from zero, the float tail dropped (Math.round gave 1).
    ['USD', 1.005, 0, 1.01],
  ])('%s: opening %s, moved %s, holds %s', async (currency, opening, net, expected) => {
    const service = serviceFor(currency, opening, net);

    await expect(service.summary('ws-1')).resolves.toMatchObject({ assets: expected, debts: 0 });
    await expect(service.series('wallet-1', 'ws-1')).resolves.toEqual([
      { date: '2026-03-05', balance: expected },
    ]);
    const month = await service.balanceDays('ws-1', '2026-03');
    expect(JSON.stringify(month)).toContain(String(expected));
  });
});
