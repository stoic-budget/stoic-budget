import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Statement } from '../../src/entities/statement.entity';
import { StatementListService } from '../../src/modules/statements/statement-list.service';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/**
 * A category pick or an attached file that read the statement before someone
 * moved it to the trash writes what it changes, and the statement stays there.
 */
describe('Picking a category or attaching a file leaves a trash made meanwhile in place (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  let categoryId: string;
  let booked = 0;
  const email = `file-edit-keeps-trash-${Date.now()}@example.com`;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  /** A manual expense: a statement with one row. */
  const book = async () => {
    const { body } = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', `${20 + booked}.40`)
      .field('currency', 'EUR')
      .field('merchant', 'ACME Market')
      .field('categoryId', categoryId)
      .field('date', `2026-08-0${++booked}`)
      .expect(201);
    return body.id as string;
  };
  const stored = async (id: string) => {
    const [statement] = await dataSource.query(
      `SELECT deleted_at AS "deletedAt", category_id AS "categoryId", file_name AS "fileName",
        parsing_details #>> '{importPreview,attachments}' AS "attachments" FROM statements WHERE id = $1`,
      [id],
    );
    const rows = await dataSource.query('SELECT is_duplicate FROM transactions WHERE statement_id = $1', [id]);
    return { ...statement, counted: rows.map((row: { is_duplicate: boolean }) => !row.is_duplicate) };
  };

  /**
   * Someone moves the statement to the trash right after the edit has read it:
   * the `nth` load of it through `target[method]` is the edit's own.
   */
  const trashAfterLoad = (target: object, method: string, id: string, nth: number) => {
    const original = (target as Record<string, (...args: unknown[]) => Promise<unknown>>)[method].bind(target);
    let loads = 0;
    let trashed = false;
    return vi.spyOn(target as never, method as never).mockImplementation((async (...args: unknown[]) => {
      const loaded = await original(...args);
      const first = args[0] as { where?: { id?: string } } | string;
      const isOurs = typeof first === 'string' ? first === id : first?.where?.id === id;
      if (isOurs && !trashed && ++loads === nth) {
        trashed = true;
        await as(request(server()).post(`/statements/${id}/trash`)).expect(200);
      }
      return loaded;
    }) as never);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0].id;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  const inTrash = { deletedAt: expect.any(Date), counted: [false] };

  it('picking a category for the file in storage', async () => {
    const id = await book();
    const otherCategory = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[1].id;
    // The first load is the access check, the second the pick's own.
    const spy = trashAfterLoad(dataSource.getRepository(Statement), 'findOne', id, 2);

    await as(request(server()).patch(`/storage/files/${id}/category`)).send({ categoryId: otherCategory }).expect(200);
    expect(spy).toHaveBeenCalled();

    expect(await stored(id)).toMatchObject({ ...inTrash, categoryId: otherCategory });
  });

  it('attaching a file to the statement', async () => {
    const id = await book();
    const spy = trashAfterLoad(app.get(StatementListService), 'findOne', id, 1);

    await as(request(server()).post(`/statements/${id}/attach-file`))
      .attach('file', Buffer.from('Date,Description,Amount\n08/01/2026,ACME Market,-20.40\n'), {
        filename: 'acme-receipt.csv',
        contentType: 'text/csv',
      })
      .expect(200);
    expect(spy).toHaveBeenCalled();

    // A manual expense counts its attached file, and the count is stored with it.
    expect(await stored(id)).toMatchObject({ ...inTrash, fileName: 'acme-receipt.csv', attachments: '1' });
  });
});
