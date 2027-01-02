import type { PropertyKind, PropertyLine } from '@/app/lib/contracts';
import type { ContractInput } from '@/app/lib/query-fn-schema';

export type PropertyBody = ContractInput<'UpdatePropertyBody'>;

/** The drawer's fields, as typed. `debt` is `kind:id`, or empty for none. */
export interface PropertyForm {
  area: string;
  areaUnit: 'm2' | 'ft2';
  yearBuilt: string;
  address: string;
  make: string;
  model: string;
  year: string;
  mileage: string;
  mileageUnit: 'km' | 'mi';
  debt: string;
  depreciationRate: string;
}

type NumberField = 'area' | 'yearBuilt' | 'year' | 'mileage' | 'depreciationRate';

/** The contract's length caps on the text fields (VehicleAttributes, RealEstateAttributes). */
export const TEXT_MAX: Partial<Record<keyof PropertyForm, number>> = {
  address: 200,
  make: 60,
  model: 60,
};

const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

/** A stored number as field text: three decimals are padded, or "12.125" would read as thousands. */
const numberText = (value: unknown): string => {
  const typed = text(value);
  return /^\d+\.\d{3}$/.test(typed) ? `${typed}0` : typed;
};

/** The form for a property as the net worth page has it now. */
export function toForm(line: PropertyLine): PropertyForm {
  const attributes: Record<string, unknown> = line.attributes ?? {};
  return {
    area: numberText(attributes.area),
    areaUnit: attributes.areaUnit === 'ft2' ? 'ft2' : 'm2',
    yearBuilt: text(attributes.yearBuilt),
    address: text(attributes.address),
    make: text(attributes.make),
    model: text(attributes.model),
    year: text(attributes.year),
    mileage: numberText(attributes.mileage),
    mileageUnit: attributes.mileageUnit === 'mi' ? 'mi' : 'km',
    debt: line.debt ? `${line.debt.kind}:${line.debt.id}` : '',
    depreciationRate: line.depreciationRate === null ? '' : String(line.depreciationRate),
  };
}

/** The contract's two-decimal check, float noise included (8.2 * 100 is 819.999…). */
const atMostTwoDecimals = (value: number) => Math.abs(Math.round(value * 100) - value * 100) < 1e-6;

const NUMBER_RULES: Record<NumberField, (value: number) => boolean> = {
  area: value => value > 0 && value <= 1_000_000,
  yearBuilt: value => Number.isInteger(value) && value >= 1000 && value <= 2100,
  year: value => Number.isInteger(value) && value >= 1886 && value <= 2100,
  mileage: value => value >= 0 && value <= 10_000_000,
  depreciationRate: value => value > 0 && value <= 100 && atMostTwoDecimals(value),
};

/** Only the fields the drawer shows for this kind. */
const FIELDS_OF: Record<PropertyKind, NumberField[]> = {
  real_estate: ['area', 'yearBuilt'],
  vehicle: ['year', 'mileage', 'depreciationRate'],
};

/** Whole counts: a lone "120,000" or "120.000" can only be thousands. */
const WHOLE: ReadonlySet<NumberField> = new Set(['mileage', 'year', 'yearBuilt']);
/** "120,000", "1.200.000", "1 200": groups of three after the first, one mark throughout. */
const GROUPED = /^[1-9]\d{0,2}([.,\s'’])\d{3}(?:\1\d{3})*$/;
const LONE_GROUP = /^[1-9]\d{0,2}[.,]\d{3}$/;

const parse = (value: string, field: NumberField): number | null => {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const grouped = GROUPED.exec(trimmed);
  if (grouped) {
    // An area of "1,200" is 1200 to some and 1.2 to others: never guess, the field says so.
    if (!WHOLE.has(field) && LONE_GROUP.test(trimmed)) {
      return Number.NaN;
    }
    return Number(trimmed.split(grouped[1]).join(''));
  }
  return Number(trimmed.replace(',', '.')); // not money: area, year, mileage and a depreciation rate
};

/** The number fields of this kind that hold something the server would refuse. */
export function invalidFields(form: PropertyForm, kind: PropertyKind): NumberField[] {
  return FIELDS_OF[kind].filter(field => {
    const value = parse(form[field], field);
    return value !== null && !(Number.isFinite(value) && NUMBER_RULES[field](value));
  });
}

const compact = (entries: Record<string, string | number | null>) => {
  const kept = Object.fromEntries(
    Object.entries(entries).filter(([, value]) => value !== null && value !== ''),
  );
  return Object.keys(kept).length > 0 ? kept : null;
};

/**
 * The request for exactly what the drawer shows for this kind: a flat never
 * sends a car's fields or a depreciation rate, a unit goes only with its
 * number, and an empty field is left out. Null while a number is invalid.
 */
export function formToBody(form: PropertyForm, kind: PropertyKind): PropertyBody | null {
  if (invalidFields(form, kind).length > 0) return null;
  const [debtKind, debtId] = form.debt.split(':');
  const debt: PropertyBody['debt'] =
    (debtKind === 'wallet' || debtKind === 'liability') && debtId
      ? { kind: debtKind, id: debtId }
      : null;
  if (kind === 'real_estate') {
    const area = parse(form.area, 'area');
    return {
      attributes: compact({
        area,
        areaUnit: area === null ? null : form.areaUnit,
        yearBuilt: parse(form.yearBuilt, 'yearBuilt'),
        address: form.address.trim(),
      }) as PropertyBody['attributes'],
      debt,
    };
  }
  const mileage = parse(form.mileage, 'mileage');
  return {
    attributes: compact({
      make: form.make.trim(),
      model: form.model.trim(),
      year: parse(form.year, 'year'),
      mileage,
      mileageUnit: mileage === null ? null : form.mileageUnit,
    }) as PropertyBody['attributes'],
    debt,
    depreciationRate: parse(form.depreciationRate, 'depreciationRate'),
  };
}
