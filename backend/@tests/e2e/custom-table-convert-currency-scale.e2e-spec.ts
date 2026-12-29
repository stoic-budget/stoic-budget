import { ConvertedToStatement } from '../../src/contracts';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail } from './helpers/e2e-app';

/**
 * A custom table converted into a statement books each row to its currency's
 * stored scale: the fils of a KWD row, the cent of a EUR one (#2164).
 */
describe('Custom table to statement: amounts to the currency’s own decimals (e2e)', () => {
  const email = `convert-scale-${Date.now()}@example.com`;
  const vendor = 'ACME Store';
  let ctx: ContractApp;
  const call: ContractApp['call'] = (...args) => ctx.call(...args);

  /** A table of dated amounts in `currency`, converted; the booked amounts and the statement's total. */
  const convert = async (name: string, currency: string, amounts: number[]) => {
    const tableId = (await call('post', '/custom-tables', { name }).expect(201)).body.id;
    const keys: Record<string, string> = {};
    for (const [title, type] of [
      ['Date', 'date'],
      ['Amount', 'number'],
      ['Vendor', 'text'],
      ['Currency', 'text'],
    ]) {
      keys[title] = (await call('post', `/custom-tables/${tableId}/columns`, { title, type })).body.key;
    }
    for (const amount of amounts) {
      await call('post', `/custom-tables/${tableId}/rows`, {
        data: {
          [keys.Date]: '2026-10-01',
          [keys.Amount]: amount,
          [keys.Vendor]: vendor,
          [keys.Currency]: currency,
        },
      }).expect(201);
    }
    const converted = await ctx.answer(
      ConvertedToStatement,
      call('post', `/custom-tables/${tableId}/convert-to-statement`),
    );
    const rows: Array<{ amount: string }> = await ctx.dataSource.query(
      'SELECT amount FROM transactions WHERE statement_id = $1 ORDER BY amount',
      [converted.statementId],
    );
    const [statement] = await ctx.dataSource.query(
      'SELECT total_debit FROM statements WHERE id = $1',
      [converted.statementId],
    );
    return {
      imported: converted.importedRows,
      amounts: rows.map(row => Number(row.amount)),
      total: Number(statement.total_debit),
    };
  };

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
  });

  afterAll(async () => {
    if (ctx) {
      await deleteUserByEmail(ctx.dataSource, email);
      await ctx.app.close();
    }
  });

  it('books KWD rows to the fils, a row of 0.004 included', async () => {
    expect(await convert('Dinar costs', 'KWD', [1.005, 2.676, 0.004])).toEqual({
      imported: 3,
      amounts: [0.004, 1.005, 2.676],
      total: 3.685,
    });
  });

  it('books EUR rows to the cent, as before', async () => {
    expect(await convert('Euro costs', 'EUR', [10.25, 2.5])).toEqual({
      imported: 2,
      amounts: [2.5, 10.25],
      total: 12.75,
    });
  });
});
