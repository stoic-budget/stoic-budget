import { PayeesService } from '../../../../src/modules/payees/payees.service';
import { ViesService } from '../../../../src/modules/reference-data/vies.service';

describe('daily VAT number re-check', () => {
  it('asks only about countries VIES covers, so the others do not fill the batch', async () => {
    const payees = { find: vi.fn(async (_options: any) => []) };
    const service = new (PayeesService as any)(payees);

    await service.recheckUnansweredVatIds(new Date('2026-01-02T06:00:00Z'));

    const asked: string[] = payees.find.mock.calls[0][0].where.countryCode.value;
    const vies = new ViesService({} as never);
    expect(asked).toEqual(expect.arrayContaining(['DE', 'PL', 'GR']));
    expect(asked.filter(code => !vies.covers(code))).toEqual([]);
    expect(asked).not.toContain('US');
  });
});
