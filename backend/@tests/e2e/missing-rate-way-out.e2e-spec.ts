vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import AdmZip from 'adm-zip';
import request from 'supertest';
import { DataSource } from 'typeorm';
import * as xlsx from 'xlsx';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';
import { stubRateProviders } from './helpers/money-fixture';

/**
 * A figure with no exchange rate is unknown and names the currency with the first day a rate is
 * missing from; entering a rate for that day makes the figure appear, with the unrated part in it.
 */
describe('The way out of an unknown total (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  const email = `missing-rate-way-out-${Date.now()}@example.com`;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const get = async (url: string) => (await as(request(server()).get(url)).expect(200)).body;
  const post = async (url: string, body: object) =>
    (await as(request(server()).post(url)).send(body).expect(201)).body;
  const rate = (from: string, date: string, value: number) =>
    post('/exchange-rates/manual', { from, to: 'EUR', rate: value, date });
  const sheetCells = async () => {
    const res = await as(request(server()).get('/reports/balance/export?format=excel'))
      .buffer(true)
      .parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on('data', chunk => chunks.push(chunk));
        stream.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const book = xlsx.read(res.body, { type: 'buffer' });
    return xlsx.utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]], { header: 1 });
  };
  const summaryRow = async (name: string) => {
    const res = await as(request(server()).get('/tax/pack?from=2025-01-01&to=2025-12-31'))
      .buffer(true)
      .parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on('data', chunk => chunks.push(chunk));
        stream.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const csv = new AdmZip(res.body as Buffer).readAsText('summary.csv');
    return csv.split(/\r?\n/).find(line => line.includes(name));
  };
  const investmentsLine = (sheet: { assets: { sections: any[] } }) => {
    const find = (nodes: any[]): any =>
      nodes.reduce(
        (found, node) => found ?? (node.code === 'ASSET_INVESTMENTS' ? node : find(node.children)),
        undefined,
      );
    return find(sheet.assets.sections);
  };

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'EUR' })
      .expect(200);
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('a holding with no rate: no asset total on the sheet or net worth, and a rate brings it back', async () => {
    const account = await post('/investments/accounts', { name: 'Example Broker', kind: 'investment' });
    // No price is not no rate: it is left out, and blanks nothing.
    await post(`/investments/accounts/${account.id}/holdings`, {
      name: 'Example Unpriced',
      quantity: 5,
      price: 0,
      priceCurrency: 'MNT',
    });
    expect((await get('/reports/balance/sheet')).assets.total).toBe(0);
    await post(`/investments/accounts/${account.id}/holdings`, {
      name: 'Example Euro Fund',
      quantity: 1,
      price: 100,
      priceCurrency: 'EUR',
    });
    await post(`/investments/accounts/${account.id}/holdings`, {
      name: 'Example Fund',
      quantity: 10,
      price: 1000,
      priceCurrency: 'MNT',
    });

    const sheet = await get('/reports/balance/sheet');
    expect(sheet.assets.total).toBeNull();
    expect(investmentsLine(sheet).amount).toBeNull();
    expect(sheet.missingRates).toEqual(['MNT']);
    expect(sheet.missing).toEqual([{ currency: 'MNT', firstDay: sheet.date }]);
    const cells = await sheetCells();
    expect(cells.flat()).toContain('No exchange rate, figures unknown: MNT');
    expect(cells.find(row => row[0] === 'Total')?.[1]).toBe('—');
    expect(cells.find(row => String(row[0]).trim() === 'Example Broker')?.[1]).toBe('—');

    const netWorth = await get('/reports/net-worth');
    expect(netWorth.assetsTotal).toBeNull();
    expect(netWorth.missing).toEqual([{ currency: 'MNT', firstDay: netWorth.to }]);

    await rate('MNT', netWorth.missing[0].firstDay, 0.5);

    const rated = await get('/reports/balance/sheet');
    expect(rated.assets.total).toBe(5100);
    expect(rated.missing).toEqual([]);
    expect((await get('/reports/net-worth')).assetsTotal).toBe(5100);
  });

  it('metal bought in a currency with no rate: no cost or gain, and the currency named', async () => {
    await post('/metals/lots', {
      metal: 'XAU',
      quantity: 1,
      unitWeight: 1,
      weightUnit: 'ozt',
      price: 2000,
      priceCurrency: 'EUR',
      costTotal: 1000000,
      costCurrency: 'KHR',
      acquiredOn: '2026-01-15',
    });

    // The settings page must offer the currency, or the link leads to a form without it.
    const coverage = await get('/exchange-rates/coverage');
    // Opened without a day the page prefills the day the metal was bought, not today.
    expect(coverage.currencies).toContainEqual(
      expect.objectContaining({ currency: 'KHR', firstMissingDay: '2026-01-15' }),
    );

    const summary = await get('/metals');
    expect(summary).toMatchObject({ value: 2000, cost: null, gain: null });
    expect(summary.byMetal[0]).toMatchObject({ value: 2000, cost: null, gain: null });
    expect(summary.missing).toEqual([{ currency: 'KHR', firstDay: '2026-01-15' }]);
    const returns = await get('/investments/returns?range=all');
    expect(returns.flags).toContainEqual(
      expect.objectContaining({ code: 'missing_fx', detail: 'KHR' }),
    );
    expect(returns.flags.map((flag: { code: string }) => flag.code)).not.toContain(
      'metal_cost_missing',
    );
    // The value is known; what was paid is not, so the whole value is no gain.
    expect(returns.sources.find((row: { kind: string }) => row.kind === 'metals')).toMatchObject({
      endValue: 2000,
      contributions: null,
      gain: null,
    });

    await rate('KHR', summary.missing[0].firstDay, 0.001);
    expect(await get('/metals')).toMatchObject({ cost: 1000, gain: 1000, missing: [] });
  });

  it('payee peers: the first day to rate is named, and rating it draws the lines', async () => {
    const category = await post('/categories', { name: `Peers ${email}`, type: 'expense' });
    const day = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 5))
      .toISOString()
      .slice(0, 10);
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '5000')
      .field('currency', 'LAK')
      .field('merchant', 'ACME Store')
      .field('categoryId', category.id)
      .field('date', day)
      .expect(201);
    const [{ payee_id: payeeId }] = await dataSource.query(
      'SELECT payee_id FROM transactions WHERE statement_id = $1',
      [statement.body.id],
    );

    const peers = await get(`/payees/${payeeId}/peers`);
    expect(peers.series).toEqual([]);
    expect(peers.missing).toEqual([{ currency: 'LAK', firstDay: day }]);

    await rate('LAK', peers.missing[0].firstDay, 0.00004);
    expect((await get(`/payees/${payeeId}/peers`)).series.length).toBeGreaterThan(0);
  });

  it('tax year: no total with an unrated row in it, in the report or the pack, and a rate brings it back', async () => {
    const category = await post('/categories', {
      name: `Deductible ${email}`,
      type: 'expense',
      taxRelevant: true,
    });
    await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '70')
      .field('currency', 'XTS')
      .field('merchant', 'ACME Office')
      .field('date', '2025-03-04')
      .field('categoryId', category.id)
      .expect(201);

    const report = await get('/tax/year-report?year=2025');
    expect(report.missing).toEqual([{ currency: 'XTS', firstDay: '2025-03-04' }]);
    expect(report.categories[0].total).toBeNull();
    expect(report.total).toEqual({ income: 0, expense: null });
    // The category, its type, one row, no total: never the 0 the rated rows alone add up to.
    expect(await summaryRow(category.name)).toMatch(/,expense,1,$/);

    await rate('XTS', report.missing[0].firstDay, 2);
    const rated = await get('/tax/year-report?year=2025');
    expect(rated.categories[0].total).toBe(140);
    expect(rated.total.expense).toBe(140);
    expect(await summaryRow(category.name)).toMatch(/,expense,1,140$/);
  });

  it('DATEV preview: the first day to rate is named, and rating it clears the refusal', async () => {
    const category = await post('/categories', { name: `Datev ${email}`, type: 'expense' });
    await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '90')
      .field('currency', 'MMK')
      .field('merchant', 'ACME Office')
      .field('date', '2024-05-06')
      .field('categoryId', category.id)
      .expect(201);
    const url = '/tax/datev/preview?from=2024-01-01&to=2024-12-31';

    const preview = await get(url);
    expect(preview.skipped.foreignCurrencies).toEqual(['MMK']);
    expect(preview.skipped.missing).toEqual([{ currency: 'MMK', firstDay: '2024-05-06' }]);

    await rate('MMK', preview.skipped.missing[0].firstDay, 0.0005);
    expect((await get(url)).skipped).toMatchObject({ foreignCurrencies: [], missing: [] });
  });

  it('investment accounts: a holding with no price rate names today, with no flows at all', async () => {
    const account = await post('/investments/accounts', { name: 'Example Wallet', kind: 'investment' });
    await post(`/investments/accounts/${account.id}/holdings`, {
      name: 'Example Coin Fund',
      quantity: 2,
      price: 50,
      priceCurrency: 'BTN',
    });
    const read = async () =>
      (await get('/investments')).find((row: { id: string }) => row.id === account.id);

    const today = (await get('/exchange-rates/coverage')).today;
    expect((await read()).missing).toEqual([{ currency: 'BTN', firstDay: today }]);

    await rate('BTN', today, 0.01);
    expect(await read()).toMatchObject({ value: 1, missing: [] });
  });
});
