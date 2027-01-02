import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** The search box looks in what the cells say, never in the table's own column keys. */
describe('Custom table search (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `table-search-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Table Search Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  const column = async (tableId: string, body: Record<string, unknown>) =>
    (await as(request(server()).post(`/custom-tables/${tableId}/columns`)).send(body).expect(201))
      .body as { id: string; key: string };

  const search = async (tableId: string, text: string) => {
    const filters = JSON.stringify([{ col: '__search__', op: 'search', value: text }]);
    const res = await as(request(server()).get(`/custom-tables/${tableId}/rows`))
      .query({ filters })
      .expect(200);
    return (res.body.items as Array<{ rowNumber: number }>).map(row => row.rowNumber).sort();
  };

  it('finds rows by what their cells show, not by column keys, row ids or deleted columns', async () => {
    const shops = await as(request(server()).post('/custom-tables')).send({ name: 'Shops' }).expect(201);
    const shopName = await column(shops.body.id, { title: 'Name', type: 'text' });
    const shop = await as(request(server()).post(`/custom-tables/${shops.body.id}/rows`))
      .send({ data: { [shopName.key]: 'ACME Store' } })
      .expect(201);

    const table = await as(request(server()).post('/custom-tables')).send({ name: 'Groceries' }).expect(201);
    const tableId = table.body.id as string;
    const item = await column(tableId, { title: 'Item', type: 'text' });
    const price = await column(tableId, { title: 'Price', type: 'number' });
    const tags = await column(tableId, {
      title: 'Tags',
      type: 'multi_select',
      config: { options: ['Red', 'Blue'] },
    });
    const where = await column(tableId, {
      title: 'Shop',
      type: 'relation',
      config: { targetTableId: shops.body.id, displayColumnKey: shopName.key },
    });
    const note = await column(tableId, { title: 'Note', type: 'text' });
    await column(tableId, { title: 'Tripled', type: 'formula', config: { expression: `[${price.key}]*3` } });
    await as(request(server()).post(`/custom-tables/${tableId}/rows`))
      .send({
        data: {
          [item.key]: 'Coffee beans',
          [price.key]: 7,
          [tags.key]: ['Red', 'Blue'],
          [where.key]: shop.body.id,
          [note.key]: 'Hidden remark',
        },
      })
      .expect(201);
    await as(request(server()).post(`/custom-tables/${tableId}/rows`))
      .send({ data: { [item.key]: 'Green tea 100%', [price.key]: 4 } })
      .expect(201);
    await as(request(server()).delete(`/custom-tables/${tableId}/columns/${note.id}`)).expect(200);

    // Every column key starts with "col_": those letters are in no cell here.
    expect(await search(tableId, 'col')).toEqual([]);
    // "_" and "%" are no wildcards: only the tea's own "100%" has a percent sign.
    expect(await search(tableId, '_')).toEqual([]);
    expect(await search(tableId, '%')).toEqual([2]);
    // The relation shows the shop's name; its stored row id is no text to find.
    expect(await search(tableId, shop.body.id.slice(0, 8))).toEqual([]);
    // A multi-select is its options, not its JSON brackets and quotes.
    expect(await search(tableId, '"')).toEqual([]);
    expect(await search(tableId, 'blue')).toEqual([1]);
    // A deleted column's kept value is no longer on screen.
    expect(await search(tableId, 'remark')).toEqual([]);
    // A plain value finds its row, in any case; so does a formula's result, 7 × 3 = 21.
    expect(await search(tableId, 'coffee')).toEqual([1]);
    expect(await search(tableId, '21')).toEqual([1]);
    expect(await search(tableId, 'tea')).toEqual([2]);
  });

  it('the relation picker finds target rows by their values, not by the column keys', async () => {
    const people = await as(request(server()).post('/custom-tables')).send({ name: 'People' }).expect(201);
    const name = await column(people.body.id, { title: 'Name', type: 'text' });
    await as(request(server()).post(`/custom-tables/${people.body.id}/rows`))
      .send({ data: { [name.key]: 'Member One' } })
      .expect(201);
    const tasks = await as(request(server()).post('/custom-tables')).send({ name: 'Tasks' }).expect(201);
    const ownerColumn = await column(tasks.body.id, {
      title: 'Owner',
      type: 'relation',
      config: { targetTableId: people.body.id, displayColumnKey: name.key },
    });

    const options = async (text: string) =>
      (
        await as(request(server()).get(`/custom-tables/${tasks.body.id}/relation-options`))
          .query({ column: ownerColumn.key, search: text })
          .expect(200)
      ).body.items as unknown[];
    expect(await options('col')).toHaveLength(0);
    expect(await options('member')).toHaveLength(1);
  });
});
