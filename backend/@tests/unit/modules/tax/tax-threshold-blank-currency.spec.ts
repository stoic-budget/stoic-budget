import { TaxThresholdPeriod } from '@/entities/tax-jurisdiction.entity';
import { TransactionType } from '@/entities/transaction.entity';
import { VatStatus } from '@/entities/workspace.entity';
import { TaxThresholdService } from '@/modules/tax/tax-threshold.service';
import { createRepoMock } from '../../../helpers/create-repo-mock';

const JURISDICTION = {
  id: 'j-gb',
  code: 'GB',
  currency: 'GBP',
  registrationThreshold: '90000.00',
  thresholdPeriod: TaxThresholdPeriod.ROLLING_12M,
};

describe('registration threshold with a sale that has no currency code', () => {
  it.each([
    ['empty', ''],
    ['spaces only', '  '],
  ])('counts a %s code in the workspace currency, converted to the jurisdiction currency', async (_name, code) => {
    const workspaceRepo = createRepoMock();
    workspaceRepo.findOne.mockResolvedValue({
      id: 'ws-1',
      vatStatus: VatStatus.SMALL_BUSINESS,
      settings: null,
      taxThresholdAlertLevel: 0,
      taxThresholdAlertWindow: null,
    });
    workspaceRepo.update.mockResolvedValue({ affected: 1 });
    const transactionRepo = createRepoMock();
    transactionRepo.find.mockResolvedValue([
      {
        id: 'tx-1',
        transactionDate: new Date('2026-05-01'),
        currency: code,
        transactionType: TransactionType.INCOME,
        taxNetAmount: '1000.00',
      },
    ]);
    const getRateOrNull = vi.fn(async () => 0.5);
    const rates = { getRateOrNull, workspaceCurrency: vi.fn(async () => 'EUR') };
    const service = new TaxThresholdService(
      workspaceRepo,
      transactionRepo,
      { getCurrentJurisdiction: vi.fn(async () => JURISDICTION) } as never,
      rates as never,
      { emit: vi.fn() } as never,
    );

    const status = await service.getStatus('ws-1', new Date('2026-06-15T00:00:00.000Z'));

    expect(getRateOrNull).toHaveBeenCalledWith('EUR', 'GBP', expect.anything(), 'ws-1');
    expect(status?.turnover).toBe(500);
  });
});
