import { createRepoMock } from '../../../helpers/create-repo-mock';
import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { TransactionType } from '@/entities/transaction.entity';
import { TaxReturnsController } from '@/modules/tax/tax-returns.controller';
import { TaxReturnsService } from '@/modules/tax/tax-returns.service';

const PERIOD = { periodStart: '2026-01-01', periodEnd: '2026-03-31' };

// The return is in the jurisdiction's currency (EUR); the workspace keeps its books in USD.
function build(currency: string) {
  const returnRepo = createRepoMock();
  const transactionRepo = createRepoMock();
  transactionRepo.find.mockResolvedValue([
    {
      id: 'tx-1',
      transactionDate: new Date('2026-02-10'),
      counterpartyName: 'ACME Store',
      currency,
      transactionType: TransactionType.INCOME,
      taxAmount: '20.00',
      taxNetAmount: '100.00',
    },
  ]);
  returnRepo.find.mockResolvedValue([]);
  returnRepo.findOne.mockResolvedValue(null);
  const rates = {
    workspaceCurrency: async () => 'USD',
    getRateOrNull: async (from: string, to: string) => (from === 'USD' && to === 'EUR' ? 0.5 : null),
  };
  const service = new TaxReturnsService(
    returnRepo,
    transactionRepo,
    {
      getCurrentJurisdiction: async () => ({
        id: 'j-1',
        code: 'XX',
        currency: 'EUR',
        name: 'Testland',
      }),
    } as never,
    rates as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return new TaxReturnsController(service, {} as never);
}

describe('a return with a row whose currency code is blank', () => {
  beforeEach(() => resetWorkspaceZoneCache());

  it.each([
    ['empty', ''],
    ['spaces only', '  '],
  ])('converts a %s code from the workspace currency, not the return currency', async (_name, code) => {
    const preview = await build(code).preview('ws-1', PERIOD);

    expect(preview).toMatchObject({ outputTax: 10, missingRates: [] });
  });

  it('gives the same figure as a row that names the workspace currency', async () => {
    expect(await build('USD').preview('ws-1', PERIOD)).toMatchObject({ outputTax: 10 });
  });
});
