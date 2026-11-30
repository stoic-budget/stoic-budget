import { CreateBudgetBody, UpdateBudgetBody } from '@/contracts';
import { rejectedFields } from '../../../helpers/schema-body';

describe('budget window dates', () => {
  const body = {
    name: 'Groceries',
    categoryId: '00000000-0000-4000-8000-000000000001',
    limitAmount: 100,
    periodType: 'monthly',
  };

  it('refuses a window before 1900, which rollover would walk back to', () => {
    expect(rejectedFields(CreateBudgetBody, { ...body, startsOn: '0100-01-01' })).toEqual([
      'startsOn',
    ]);
    expect(rejectedFields(UpdateBudgetBody, { endsOn: '1899-12-31' })).toEqual(['endsOn']);
  });

  it('takes an ordinary window', () => {
    expect(
      rejectedFields(CreateBudgetBody, { ...body, startsOn: '1900-01-01', endsOn: '2026-12-31' }),
    ).toEqual([]);
  });
});
