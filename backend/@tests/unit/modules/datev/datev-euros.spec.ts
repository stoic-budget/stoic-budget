import { inEuros } from '../../../../src/modules/datev/datev-euros';

/** DATEV is a frozen format: the booked amount and the text suffix of a foreign row. */
describe('a foreign row in a euro batch', () => {
  it('books the euro value of its own day, rounded to the cent, and says what it was', async () => {
    const getRateOrNull = vi.fn(async () => 0.00123);
    const booked = await inEuros({ getRateOrNull } as never, 'KZT', 123456, '2026-03-05', 'ws-1', new Map());

    expect(getRateOrNull).toHaveBeenCalledWith('KZT', 'EUR', '2026-03-05', 'ws-1');
    expect(booked).toEqual({ amountMinor: 152, suffix: ' (KZT 1234.56)' });
  });

  it('leaves a euro row as it is and a row with no rate out', async () => {
    const none = vi.fn(async () => null);

    const noRate = new Map<string, string>();
    const book = (currency: string) =>
      inEuros({ getRateOrNull: none } as never, currency, 500, '2026-03-05', 'ws-1', noRate);

    expect(await book('EUR')).toEqual({ amountMinor: 500, suffix: '' });
    expect(await book('KZT')).toBeNull();
    // The day of the row left out is where a rate has to be set.
    expect([...noRate]).toEqual([['KZT', '2026-03-05']]);
  });
});
