import { createRepoMock } from '../../../helpers/create-repo-mock';
import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { TaxReturnStatus } from '@/entities/tax-return.entity';
import { TransactionType } from '@/entities/transaction.entity';
import { TaxReturnsController } from '@/modules/tax/tax-returns.controller';
import { TaxReturnsService } from '@/modules/tax/tax-returns.service';

const UNKNOWN = { outputTax: null, inputTax: null, netPayable: null };
const PERIOD = { periodStart: '2026-01-01', periodEnd: '2026-03-31' };
const STORED = { outputTax: '190.00', inputTax: '57.00', netPayable: '133.00' };

const row = (id: string, currency: string, taxAmount: string) => ({
  id,
  transactionDate: new Date('2026-02-10'),
  counterpartyName: 'ACME Store',
  currency,
  transactionType: TransactionType.INCOME,
  taxAmount,
  taxNetAmount: '100.00',
});

/** By default one row in the workspace currency and one in a currency with no rate. */
function build({
  jurisdiction = true,
  returns = [] as unknown[],
  rows = [row('tx-1', 'EUR', '19.00'), row('tx-2', 'XTS', '95.00')],
} = {}) {
  const returnRepo = createRepoMock();
  const transactionRepo = createRepoMock();
  let saved: unknown = null;
  transactionRepo.find.mockResolvedValue(rows);
  returnRepo.find.mockImplementation(async (query: { order?: unknown }) =>
    // The list is the one ordered read; the other asks for filed returns.
    query.order ? returns : [],
  );
  returnRepo.findOne.mockResolvedValue(null);
  returnRepo.save.mockImplementation(async (input: unknown) => (saved = input));
  Object.assign(returnRepo, { findOneByOrFail: async () => saved });

  const service = new TaxReturnsService(
    returnRepo,
    transactionRepo,
    {
      getCurrentJurisdiction: async () =>
        jurisdiction ? { id: 'j-1', code: 'XX', currency: 'EUR', name: 'Testland' } : null,
    } as never,
    { getRateOrNull: async () => null } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, controller: new TaxReturnsController(service, {} as never) };
}

const stored = (status: TaxReturnStatus) => ({ id: status, status, ...PERIOD, ...STORED });

describe('tax returns with a row that has no exchange rate', () => {
  beforeEach(() => resetWorkspaceZoneCache());

  it('previews the period with no figures, and names the row left out', async () => {
    const preview = await build().controller.preview('ws-1', PERIOD);

    expect(preview).toMatchObject({
      ...UNKNOWN,
      missingRates: [{ transactionId: 'tx-2', currency: 'XTS' }],
    });
  });

  it('answers the draft of the period with no figures', async () => {
    const draft = await build().service.getForPeriod('ws-1', PERIOD.periodStart, PERIOD.periodEnd);

    expect(draft).toMatchObject(UNKNOWN);
  });

  it('renders the draft document with no figures', async () => {
    const input = await build().service.buildDocumentInput(
      'ws-1',
      PERIOD.periodStart,
      PERIOD.periodEnd,
    );

    expect(input).toMatchObject(UNKNOWN);
  });

  it('names the rows left out in the draft CSV', async () => {
    const { buffer } = await build().service.export(
      'ws-1',
      PERIOD.periodStart,
      PERIOD.periodEnd,
      'csv',
    );

    expect(buffer.toString()).toContain('No exchange rate,2026-02-10 XTS ACME Store');
  });

  it('lists a draft with no figures and a filed return as it was filed', async () => {
    const { service } = build({
      returns: [stored(TaxReturnStatus.DRAFT), stored(TaxReturnStatus.FILED)],
    });

    const [draft, filed] = await service.findAll('ws-1');

    expect(draft).toMatchObject(UNKNOWN);
    expect(filed).toMatchObject(STORED);
  });

  it('lists a rated draft in decimal strings, computed live, and a filed one as stored', async () => {
    const { service } = build({
      rows: [row('tx-1', 'EUR', '19.00')],
      returns: [stored(TaxReturnStatus.DRAFT), stored(TaxReturnStatus.FILED)],
    });

    const [draft, filed] = await service.findAll('ws-1');

    expect(draft).toMatchObject({ outputTax: '19.0000', netPayable: '19.0000' });
    // What was submitted, not what its rows add up to today.
    expect(filed).toMatchObject(STORED);
  });

  it('does not vouch for a stored draft once there is no jurisdiction to compute it', async () => {
    const { service } = build({ jurisdiction: false, returns: [stored(TaxReturnStatus.DRAFT)] });

    const [draft] = await service.findAll('ws-1');

    expect(draft).toMatchObject(UNKNOWN);
  });
});
