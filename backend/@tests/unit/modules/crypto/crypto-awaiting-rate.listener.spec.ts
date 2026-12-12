import { CryptoWalletKind } from '@/entities/crypto-wallet.entity';
import { CryptoAwaitingRateListener } from '@/modules/crypto/crypto-awaiting-rate.listener';

describe('CryptoAwaitingRateListener', () => {
  it('does not keep the rate request waiting for the chain explorers', async () => {
    const wallets = {
      find: vi.fn(async () => [{ id: 'wallet-1', kind: CryptoWalletKind.ONCHAIN }]),
    };
    const sync = { syncWallet: vi.fn(() => new Promise(() => {})) };
    const listener = new CryptoAwaitingRateListener(wallets as never, sync as never, {} as never);

    await listener.retry({ workspaceId: 'ws-1' });

    expect(sync.syncWallet).toHaveBeenCalledTimes(1);
  });
});
