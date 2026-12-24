import { describe, expect, it } from 'vitest';
import { readRowFigure, signedRowAmount } from './row-amount';

describe('signedRowAmount', () => {
  it('keeps the fils of a three-decimal currency and signs money out', () => {
    expect(signedRowAmount('out', 12.345, 'KWD')).toBe(-12.345);
    expect(signedRowAmount('in', 2000.125, 'TND')).toBe(2000.125);
  });

  it('cuts a USD amount to cents and a JPY amount to whole yen, as before', () => {
    expect(signedRowAmount('out', 0.1 + 0.2, 'USD')).toBe(-0.3);
    expect(signedRowAmount('in', 12.34, 'USD')).toBe(12.34);
    expect(signedRowAmount('in', 1500.55, 'JPY')).toBe(1500.55);
  });

  it('keeps three decimals while the currency is unknown, for the server to judge', () => {
    expect(signedRowAmount('out', 12.345)).toBe(-12.345);
  });
});

describe('readRowFigure', () => {
  it('refuses a lone group of three with no currency, as thousands or decimals alike (#1853)', () => {
    expect(readRowFigure('5,000')).toBeNull();
    expect(readRowFigure('1.500')).toBeNull();
  });

  it('reads a figure that can only carry decimals with no currency (#1853)', () => {
    expect(readRowFigure('1234.567')).toBe(1234.567);
    expect(readRowFigure('1000,500')).toBe(1000.5);
  });

  it("reads a lone group in the statement's currency (#1853)", () => {
    expect(readRowFigure('5.000', 'KWD')).toBe(5);
  });
});
