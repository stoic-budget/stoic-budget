import { describe, expect, it } from 'vitest';
import { moneyText, readBalanceField, readTypedMoney } from './typed-money';

describe('readTypedMoney', () => {
  it.each([
    ['12,50', 12.5],
    ['12.50', 12.5],
    ['1 234,56', 1234.56],
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
  ])('reads "%s" as %s in every kind of field', (text, value) => {
    expect(readTypedMoney(text, 'EUR')).toBe(value);
    expect(readTypedMoney(text, 'EUR', { grouped: true, signed: true })).toBe(value);
  });

  it.each(['1,234', '1.234', '1 50', 'abc', '', '1e3', '-5'])('answers null, not 0, for "%s"', text => {
    expect(readTypedMoney(text, 'EUR')).toBeNull();
  });

  it('reads three decimals as decimals in a three-decimal currency, grouped or not', () => {
    expect(readTypedMoney('1.234', 'KWD')).toBe(1.234);
    expect(readTypedMoney('0,125', 'KWD')).toBe(0.125);
    expect(readTypedMoney('5.250', 'KWD', { grouped: true })).toBe(5.25);
  });

  it('reads a lone group as thousands only where the field says so, never as a fraction', () => {
    expect(readTypedMoney('1,500', 'EUR', { grouped: true })).toBe(1500);
    expect(readTypedMoney('1.234.567', 'EUR', { grouped: true })).toBe(1234567);
    expect(readTypedMoney('1’500', 'EUR', { grouped: true })).toBe(1500);
    expect(readTypedMoney('0,125', 'EUR', { grouped: true })).toBeNull();
    // Used to read as 100000 in the filters and the ROI calculator.
    expect(readTypedMoney('10,0000', 'EUR', { grouped: true })).toBeNull();
  });

  it.each(['1,500', '12,345'])('refuses "%s" in a plain dinar field too: it may be thousands', text => {
    expect(readTypedMoney(text, 'KWD')).toBeNull();
    expect(readTypedMoney(text, 'BHD', { minorOnly: true })).toBeNull();
  });

  it.each(['1,500', '12,345', '−1,500'])('refuses "%s" in a grouped dinar field: it may be thousands', text => {
    expect(readTypedMoney(text, 'KWD', { grouped: true, signed: true })).toBeNull();
    expect(readTypedMoney(text, 'BHD', { grouped: true, signed: true, minorOnly: true })).toBeNull();
  });

  it.each([
    ['12.500', 12.5],
    ['0,125', 0.125],
    ['1,50', 1.5],
    ['1 500,250', 1500.25],
    ['1,500.250', 1500.25],
    ['1,500,000', 1_500_000],
  ])('still reads "%s" in a grouped dinar field', (text, value) => {
    expect(readTypedMoney(text, 'KWD', { grouped: true })).toBe(value);
  });

  it('takes a minus only in a signed field', () => {
    expect(readTypedMoney('−1 500,50', 'EUR', { signed: true })).toBe(-1500.5);
    expect(readTypedMoney('--5', 'EUR', { signed: true })).toBeNull();
  });

  it('refuses a finer figure than the currency holds when the column cannot', () => {
    expect(readTypedMoney('1,2345', 'EUR', { minorOnly: true })).toBeNull();
    expect(readTypedMoney('1,5', 'JPY', { minorOnly: true })).toBeNull();
    expect(readTypedMoney('1,2345', 'EUR')).toBe(1.2345);
  });

  it('prefills a stored figure so that it reads back as itself', () => {
    expect(moneyText(12.345)).toBe('12.3450');
    expect(readTypedMoney(moneyText(12.345), 'EUR')).toBe(12.345);
    expect(moneyText(1500)).toBe('1500');
    expect(moneyText(12.345, 'KWD')).toBe('12.345');
    expect(readTypedMoney(moneyText(12.345, 'KWD'), 'KWD', { minorOnly: true })).toBe(12.345);
  });
});

describe('readBalanceField', () => {
  it('reads an emptied field as the dash for zero', () => {
    expect(readBalanceField('  ', 'EUR')).toBe(0);
  });

  it('reads a grouped balance whole, not up to its first separator', () => {
    expect(readBalanceField('1,500.50', 'EUR')).toBe(1500.5);
    expect(readBalanceField('-2,000', 'EUR')).toBe(-2000);
  });

  it('refuses text that reads two ways, and text that is no number', () => {
    expect(readBalanceField('1,500', 'KWD')).toBeNull();
    expect(readBalanceField('12abc', 'EUR')).toBeNull();
  });
});
