import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import type { TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource, type EntityManager } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { STATEMENT_PARSING_QUEUE } from '../../src/modules/parsing/queue/statement-parsing.queue';
import { StatementParsingProcessor } from '../../src/modules/parsing/queue/statement-parsing.processor';
import { StatementTrashService } from '../../src/modules/statements/statement-trash.service';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/**
 * Trashing and restoring write the trash state alone: what the parse stored
 * after the request read the statement (its status, totals, log) stays.
 */
describe('Trash and restore leave the rest of a statement as stored (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  const email = `trash-stale-save-${Date.now()}@example.com`;
  const uploaded: string[] = [];

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const stored = async (id: string) =>
    (
      await dataSource.query(
        'SELECT status, total_transactions AS "total", deleted_at AS "deletedAt" FROM statements WHERE id = $1',
        [id],
      )
    )[0];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    // No parse runs here: the test plays the parse's last save itself.
    await app.get(StatementParsingProcessor).worker.pause();
  });

  afterAll(async () => {
    const queue = app.get<Queue>(getQueueToken(STATEMENT_PARSING_QUEUE));
    await Promise.all(uploaded.map(id => queue.remove(id)));
    app.get(StatementParsingProcessor).worker.resume();
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  /** An upload whose parse is still running, as the trash or restore request reads it. */
  const uploadBeingParsed = async () => {
    const { body } = await as(request(server()).post('/statements/upload'))
      .attach(
        'files',
        Buffer.from(['Date,Description,Amount', `07/0${uploaded.length + 1}/2026,ACME Market,-8.00`].join('\n')),
        { filename: `export-${uploaded.length}.csv`, contentType: 'text/csv' },
      )
      .expect(201);
    const id: string = body.data[0].id;
    uploaded.push(id);
    await dataSource.query(`UPDATE statements SET status = 'processing' WHERE id = $1`, [id]);
    return id;
  };

  /** The parse stores its result after the request read the statement, before it writes. */
  const parseFinishesDuringTheNextWrite = (id: string) => {
    const manager = (app.get(StatementTrashService) as unknown as { statementRepository: { manager: EntityManager } })
      .statementRepository.manager;
    const transaction = manager.transaction.bind(manager) as (work: unknown) => Promise<unknown>;
    return vi.spyOn(manager, 'transaction').mockImplementationOnce((async (work: unknown) => {
      await dataSource.query(`UPDATE statements SET status = 'completed', total_transactions = 1 WHERE id = $1`, [id]);
      return transaction(work);
    }) as never);
  };

  const routes = {
    statements: { trash: (id: string) => `/statements/${id}/trash`, restore: (id: string) => `/statements/${id}/restore` },
    storage: {
      trash: (id: string) => `/storage/files/${id}/trash`,
      restore: (id: string) => `/storage/files/${id}/trash/restore`,
    },
  };
  const post = async (path: string) => {
    const res = await as(request(server()).post(path));
    expect([200, 201]).toContain(res.status);
  };

  describe.each(Object.entries(routes))('from the %s page', (_page, route) => {
    it('a trash keeps the status and totals the parse stored meanwhile', async () => {
      const id = await uploadBeingParsed();
      const spy = parseFinishesDuringTheNextWrite(id);

      await post(route.trash(id));
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();

      expect(await stored(id)).toMatchObject({ status: 'completed', total: 1, deletedAt: expect.any(Date) });
    });

    it('a restore keeps the status and totals the parse stored meanwhile', async () => {
      const id = await uploadBeingParsed();
      await post(route.trash(id));
      const spy = parseFinishesDuringTheNextWrite(id);

      await post(route.restore(id));
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();

      expect(await stored(id)).toMatchObject({ status: 'completed', total: 1, deletedAt: null });
    });
  });
});
