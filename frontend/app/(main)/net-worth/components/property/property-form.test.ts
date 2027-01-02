import { describe, expect, it } from 'vitest';
import type { PropertyLine } from '@/app/lib/contracts';
import { formToBody, invalidFields, toForm } from './property-form';

const line = (patch: Partial<PropertyLine> = {}): PropertyLine => ({
  accountId: 'account-1',
  name: 'Real estate',
  kind: 'real_estate',
  value: 300_000,
  estimated: false,
  valuedOn: '2026-10-01',
  depreciationRate: null,
  attributes: null,
  debt: null,
  equity: 300_000,
  ltv: null,
  ...patch,
});

describe('property form', () => {
  it('reads what the property holds now', () => {
    const form = toForm(
      line({
        attributes: { area: 72.5, areaUnit: 'ft2', address: '1 Example Street' },
        debt: { kind: 'liability', id: 'mortgage-1', name: 'Mortgage', amount: 1, missing: [] },
      }),
    );
    expect(form).toMatchObject({
      area: '72.5',
      areaUnit: 'ft2',
      address: '1 Example Street',
      debt: 'liability:mortgage-1',
      depreciationRate: '',
    });
  });

  it('sends a flat its own fields only, never a car’s or a depreciation rate', () => {
    const form = {
      ...toForm(line()),
      area: '64',
      yearBuilt: '1998',
      make: 'ACME',
      depreciationRate: '15',
      debt: 'wallet:loan-1',
    };
    expect(formToBody(form, 'real_estate')).toEqual({
      attributes: { area: 64, areaUnit: 'm2', yearBuilt: 1998 },
      debt: { kind: 'wallet', id: 'loan-1' },
    });
  });

  it('sends a car its fields and its rate, and a unit only with its number', () => {
    const form = {
      ...toForm(line({ kind: 'vehicle' })),
      make: ' ACME ',
      year: '2019',
      depreciationRate: '12,5',
      area: '50',
    };
    expect(formToBody(form, 'vehicle')).toEqual({
      attributes: { make: 'ACME', year: 2019 },
      debt: null,
      depreciationRate: 12.5,
    });
  });

  it('clears what was emptied', () => {
    const form = toForm(
      line({
        kind: 'vehicle',
        attributes: { make: 'ACME' },
        depreciationRate: 10,
        debt: { kind: 'wallet', id: 'loan-1', name: 'Loan', amount: 1, missing: [] },
      }),
    );
    expect(formToBody({ ...form, make: '', depreciationRate: '', debt: '' }, 'vehicle')).toEqual({
      attributes: null,
      debt: null,
      depreciationRate: null,
    });
  });

  it('takes a two-decimal rate whatever floating point makes of it', () => {
    const vehicle = toForm(line({ kind: 'vehicle' }));
    for (const rate of ['2.3', '8.2', '16.4', '1.15']) {
      const form = { ...vehicle, depreciationRate: rate };
      expect(invalidFields(form, 'vehicle')).toEqual([]);
      expect(formToBody(form, 'vehicle')?.depreciationRate).toBe(Number(rate));
    }
    expect(invalidFields({ ...vehicle, depreciationRate: '8.255' }, 'vehicle')).toEqual([
      'depreciationRate',
    ]);
  });

  it('holds back numbers the server would refuse, only among the fields shown', () => {
    const form = { ...toForm(line()), yearBuilt: '1998.5', mileage: 'far' };
    expect(invalidFields(form, 'real_estate')).toEqual(['yearBuilt']);
    expect(formToBody(form, 'real_estate')).toBeNull();
    expect(invalidFields({ ...form, depreciationRate: '101' }, 'vehicle')).toEqual([
      'mileage',
      'depreciationRate',
    ]);
  });

  const attributesOf = (body: ReturnType<typeof formToBody>) =>
    (body?.attributes ?? null) as Record<string, unknown> | null;
  const car = line({ kind: 'vehicle', name: 'Car', value: 20_000, equity: 20_000 });

  it.each([
    ['120,000', 120_000],
    ['120.000', 120_000],
    ['120 000', 120_000],
    ['1,200,000', 1_200_000],
    ['85000', 85_000],
    ['12,5', 12.5],
  ])('reads a mileage of %s as %s, thousands marks and all', (typed, mileage) => {
    const body = formToBody({ ...toForm(car), mileage: typed }, 'vehicle');
    expect(attributesOf(body)?.mileage).toBe(mileage);
  });

  it('refuses an area of 1,200 or 1.200, which reads as thousands or as decimals, instead of saving 1.2', () => {
    for (const area of ['1,200', '1.200']) {
      const form = { ...toForm(line()), area, areaUnit: 'ft2' as const };
      expect(invalidFields(form, 'real_estate')).toEqual(['area']);
      expect(formToBody(form, 'real_estate')).toBeNull();
    }
  });

  it('still reads an area with a decimal comma, or grouped with a space', () => {
    expect(attributesOf(formToBody({ ...toForm(line()), area: '85,5' }, 'real_estate'))?.area).toBe(85.5);
    expect(attributesOf(formToBody({ ...toForm(line()), area: '1 200' }, 'real_estate'))?.area).toBe(1200);
  });

  it('sends back a stored area or mileage with three decimals as it was, not as thousands', () => {
    const flat = line({ attributes: { area: 250.125, areaUnit: 'm2' } });
    expect(attributesOf(formToBody(toForm(flat), 'real_estate'))?.area).toBe(250.125);
    const driven = line({ ...car, attributes: { mileage: 12.125, mileageUnit: 'km' } });
    expect(attributesOf(formToBody(toForm(driven), 'vehicle'))?.mileage).toBe(12.125);
  });
});
