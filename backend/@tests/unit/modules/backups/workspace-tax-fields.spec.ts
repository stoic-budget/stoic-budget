import type { DataSource } from 'typeorm';
import { VatStatus } from '../../../../src/entities/workspace.entity';
import { workspaceTaxFields } from '../../../../src/modules/backups/workspace-record';

/** A server that knows every jurisdiction it is asked about. */
const dataSource = { query: async () => [{ '?column?': 1 }] } as unknown as DataSource;

describe('workspaceTaxFields', () => {
  it('takes the VAT status history with the status, so a copy keeps the past as it was', async () => {
    const history = [{ until: '2026-07-01', status: VatStatus.REGISTERED }];

    expect(
      await workspaceTaxFields(dataSource, {
        vatStatus: 'not_registered',
        vatStatusHistory: history,
        taxJurisdictionId: 'jur-1',
      }),
    ).toEqual({
      vatStatus: 'not_registered',
      vatStatusHistory: history,
      taxJurisdictionId: 'jur-1',
    });
  });

  it('drops history entries the app would never write', async () => {
    const kept = { until: '2026-07-01', status: VatStatus.REGISTERED };
    const fields = await workspaceTaxFields(dataSource, {
      vatStatusHistory: [
        kept,
        { until: 'soon', status: VatStatus.REGISTERED },
        { until: '2026-01-01', status: 'x' },
        null,
      ],
    });

    expect(fields.vatStatusHistory).toEqual([kept]);
  });

  it('leaves the defaults to an older snapshot that has none of them', async () => {
    expect(await workspaceTaxFields(dataSource, { name: 'Household' })).toEqual({});
  });
});
