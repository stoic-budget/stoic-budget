import { splitLotForSale } from '../../../../src/modules/investments/metal-sale';
import { lateSql } from '../../../../src/modules/payables/late-sql';

const lot = {
  id: 'lot-1',
  metal: 'gold',
  name: 'ACME Bar',
  quantity: '1',
  costCurrency: 'EUR',
  cost: '800',
  purity: 0.999,
  weight: 31.1035,
  weightUnit: 'troy_oz',
  acquiredOn: null,
  ownerUserId: null,
} as never;

describe('the day a sale with no date of its own is recorded on', () => {
  it('is the workspace day it was given, not the server clock', () => {
    const { sale } = splitLotForSale(lot, { proceeds: 1000 } as never, 'EUR', '2026-03-30');

    expect(sale.soldOn).toBe('2026-03-30');
  });

  it('keeps the day the person typed', () => {
    const { sale } = splitLotForSale(
      lot,
      { proceeds: 1000, soldOn: '2026-02-01' } as never,
      'EUR',
      '2026-03-30',
    );

    expect(sale.soldOn).toBe('2026-02-01');
  });
});

describe('the paid-late test', () => {
  it('cuts the day a payment was made on in the workspace zone', () => {
    expect(lateSql('$3::date', '$4::text')).toContain('AT TIME ZONE $4::text');
  });
});
