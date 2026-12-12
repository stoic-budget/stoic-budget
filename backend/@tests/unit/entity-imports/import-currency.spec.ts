import { importCurrency } from '../../../src/modules/entity-imports/helpers/import-values';

const dataSourceOf = (currency: string | null) =>
  ({ getRepository: () => ({ findOne: async () => ({ currency }) }) }) as never;

describe('importCurrency', () => {
  let before: string | undefined;
  beforeEach(() => {
    before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
  });
  afterEach(() => {
    if (before === undefined) delete process.env.DEFAULT_CURRENCY;
    else process.env.DEFAULT_CURRENCY = before;
  });

  it('keeps the code the form gave, in upper case', async () => {
    await expect(importCurrency(dataSourceOf('KZT'), 'ws-1', 'eur')).resolves.toBe('EUR');
  });

  it('reads an empty currency as the workspace currency, not the installation default', async () => {
    await expect(importCurrency(dataSourceOf('KZT'), 'ws-1', undefined)).resolves.toBe('KZT');
    await expect(importCurrency(dataSourceOf('KZT'), 'ws-1', '')).resolves.toBe('KZT');
  });

  it('falls to the installation default only when the workspace has no readable currency', async () => {
    await expect(importCurrency(dataSourceOf(null), 'ws-1', undefined)).resolves.toBe('JPY');
  });

  it('keeps a code that is not a currency, and fails when the workspace cannot be read', async () => {
    await expect(importCurrency(dataSourceOf('KZT'), 'ws-1', 'usdt')).resolves.toBe('USDT');
    const broken = {
      getRepository: () => ({
        findOne: async () => {
          throw new Error('database unavailable');
        },
      }),
    } as never;

    await expect(importCurrency(broken, 'ws-1', undefined)).rejects.toThrow('database unavailable');
  });
});
