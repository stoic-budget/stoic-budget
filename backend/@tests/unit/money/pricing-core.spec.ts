import { describe, expect, it } from 'vitest';
import { lineAmount, priceLineAmounts } from '../../../src/contracts/money/pricing';

const standard = { rate: 19, isInclusive: true, isReverseCharge: false };

describe('pricing in the money core', () => {
  it('rounds the tax of one rate once: three lines of 10.00 including 19 % are 4.79 of tax', () => {
    const lines = priceLineAmounts([1, 2, 3].map(() => ({ amountMinor: 1000, ...standard })));
    expect(lines.reduce((sum, line) => sum + line.taxMinor, 0)).toBe(479);
    expect(lines.reduce((sum, line) => sum + line.netMinor, 0)).toBe(2521);
    expect(lines.every(line => line.netMinor + line.taxMinor === line.grossMinor)).toBe(true);
  });

  it('charges nothing under reverse charge', () => {
    const [line] = priceLineAmounts([{ amountMinor: 5000, ...standard, isReverseCharge: true }]);
    expect([line.netMinor, line.taxMinor, line.grossMinor]).toEqual([5000, 0, 5000]);
  });

  it('applies a line discount rounded on its own', () => {
    expect(lineAmount({ quantity: 3, unitPrice: 9.99, adjustmentPercent: -10 })).toBe(26.97);
  });

  it('rounds a half cent away from zero in new documents (version 2), up in old ones (version 1)', () => {
    const half = { amountMinor: -250, rate: 19, isInclusive: false, isReverseCharge: false };
    expect(priceLineAmounts([half], 2)[0].taxMinor).toBe(-48);
    expect(priceLineAmounts([half], 1)[0].taxMinor).toBe(-47);
  });
});
