import { convertHeld } from '@/modules/dashboard/held-total';

/** A converter that has a rate for EUR only and notes the other currencies it was asked for. */
const converter = async (_target: string, rows: Array<{ currency: string }>) => {
  const convert = Object.assign(
    (amount: string, currency: string) => (currency === 'EUR' ? Number(amount) : 0),
    { missing: [...new Set(rows.map(row => row.currency).filter(code => code !== 'EUR'))] },
  );
  return convert;
};

describe('convertHeld', () => {
  it('names a held currency with no rate and leaves its amount out', async () => {
    const held = await convertHeld(
      converter,
      [
        { currency: 'EUR', balance: '100' },
        { currency: 'XTS', balance: '50' },
      ],
      'EUR',
      'ws-1',
    );

    expect(held).toEqual({ total: 100, leftOut: ['XTS'] });
  });

  it('does not ask a rate for a balance that nets to float noise', async () => {
    const held = await convertHeld(
      converter,
      [
        { currency: 'EUR', balance: '100' },
        { currency: 'XTS', balance: '1.4e-14' },
      ],
      'EUR',
      'ws-1',
    );

    expect(held).toEqual({ total: 100, leftOut: [] });
  });

  it('leaves out a currency an account has an unrated row in, even when it has a rate today', async () => {
    const withToday = async () =>
      Object.assign((amount: string) => Number(amount), { missing: [] as string[] });
    const held = await convertHeld(
      withToday,
      [
        { currency: 'EUR', balance: '100' },
        { currency: 'XTS', balance: '0', unrated: true },
      ],
      'EUR',
      'ws-1',
    );

    expect(held).toEqual({ total: 100, leftOut: ['XTS'] });
  });
});
