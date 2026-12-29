import { CryptoImportService } from '@/modules/crypto/crypto-import.service';
import { builtInCoins } from '../../../helpers/coins-stub';
import { withLockedWallet } from '../../../helpers/locked-wallet-mock';

/** #695: the rows are saved before exchange moves are paired; a pairing failure must not fail the import. */
const KRAKEN_CSV = [
  '"txid","refid","time","type","subtype","aclass","asset","wallet","amount","fee","balance"',
  '"K1","R1","2026-03-02 09:00:00","trade","","currency","XETH","spot",1,0,1',
  '"K2","R2","2026-06-01 09:00:00","withdrawal","","currency","XETH","spot",-1,0,0',
].join('\n');

describe('CryptoImportService when pairing exchange moves fails', () => {
  it('still answers the import it saved', async () => {
    let inserted = 0;
    const transactionRepo = {
      findOne: vi.fn(async () => null),
      createQueryBuilder: vi.fn(() => ({
        insert: vi.fn().mockReturnThis(),
        into: vi.fn().mockReturnThis(),
        values: vi.fn().mockReturnThis(),
        orIgnore: vi.fn().mockReturnThis(),
        execute: vi.fn(async () => ({ raw: [{ id: `row-${++inserted}` }] })),
      })),
      query: vi.fn(async (sql: string) => {
        if (sql.includes('crypto_wallets w')) {
          throw new Error('connection lost');
        }
        return [];
      }),
    };
    const walletRepo = {
      findOne: vi.fn(async () => ({ id: 'kraken-1', workspaceId: 'ws-1', label: 'Kraken' })),
      update: vi.fn(),
    };
    const service = new CryptoImportService(
      withLockedWallet(walletRepo, transactionRepo) as never,
      transactionRepo as never,
      {
        getUsdPrice: vi.fn(async () => 1000),
        primeHistoricalPrices: vi.fn(async () => undefined),
        neverPriced: vi.fn(() => false),
      } as never,
      { getRateOrNull: vi.fn(async () => 1) } as never,
      { getWorkspaceCurrency: vi.fn(async () => 'USD') } as never,
      { writePortfolioSnapshot: vi.fn() } as never,
      builtInCoins() as never,
      { createEvent: vi.fn() } as never,
    );

    await expect(service.importCsv('ws-1', 'user-1', KRAKEN_CSV)).resolves.toMatchObject({
      exchange: 'Kraken',
      imported: 2,
    });
    expect(transactionRepo.query).toHaveBeenCalledWith(
      expect.stringContaining('crypto_wallets w'),
      ['ws-1'],
    );
  });
});

describe('CryptoImportService with no rate to the workspace currency', () => {
  it('names the currency apart from the rows it has no price for', async () => {
    const walletRepo = {
      findOne: vi.fn(async () => ({ id: 'kraken-1', workspaceId: 'ws-1', label: 'Kraken' })),
      update: vi.fn(),
    };
    const transactionRepo = { findOne: vi.fn(async () => null), query: vi.fn(async () => []) };
    const service = new CryptoImportService(
      withLockedWallet(walletRepo, transactionRepo) as never,
      transactionRepo as never,
      {
        getUsdPrice: vi.fn(async () => 1000),
        primeHistoricalPrices: vi.fn(async () => undefined),
        neverPriced: vi.fn(() => false),
      } as never,
      { getRateOrNull: vi.fn(async () => null) } as never,
      { getWorkspaceCurrency: vi.fn(async () => 'XTS') } as never,
      { writePortfolioSnapshot: vi.fn() } as never,
      builtInCoins() as never,
      { createEvent: vi.fn() } as never,
    );

    await expect(service.importCsv('ws-1', 'user-1', KRAKEN_CSV)).resolves.toMatchObject({
      imported: 0,
      skipped: 2,
      missingRates: ['USD'],
    });
  });
});
