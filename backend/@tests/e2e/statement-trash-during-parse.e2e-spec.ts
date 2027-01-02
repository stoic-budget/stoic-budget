import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import type { TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Statement } from '../../src/entities/statement.entity';
import { STATEMENT_PARSING_QUEUE } from '../../src/modules/parsing/queue/statement-parsing.queue';
import { StatementParsingProcessor } from '../../src/modules/parsing/queue/statement-parsing.processor';
import { StatementProcessingService } from '../../src/modules/parsing/services/statement-processing.service';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/**
 * A statement moved to the trash while its parse runs stays in the trash, and
 * the rows the parse stores for it count nowhere, as the rows of any trashed
 * statement.
 */
describe('Trashing a statement while it is parsed (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let processing: StatementProcessingService;
  let owner: E2eAccount;
  const email = `trash-during-parse-${Date.now()}@example.com`;
  const uploaded: string[] = [];

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    processing = moduleFixture.get(StatementProcessingService);
    owner = await registerAccount(app, email, 'Member One');
    // The parse below runs here, where the test can step into it, not in the worker.
    await app.get(StatementParsingProcessor).worker.pause();
  });

  afterAll(async () => {
    const queue = app.get<Queue>(getQueueToken(STATEMENT_PARSING_QUEUE));
    await Promise.all(uploaded.map(id => queue.remove(id)));
    app.get(StatementParsingProcessor).worker.resume();
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('keeps it in the trash, with its new rows set aside', async () => {
    const { body } = await as(request(server()).post('/statements/upload'))
      .attach(
        'files',
        Buffer.from(['Date,Description,Amount', '07/01/2026,ACME Market,-8.00', '08/01/2026,ACME Cafe,-3.50'].join('\n')),
        { filename: 'export.csv', contentType: 'text/csv' },
      )
      .expect(201);
    const id: string = body.data[0].id;
    uploaded.push(id);

    // The parse has read the statement; the member trashes it before the parse stores anything.
    const internals = processing as unknown as {
      ensureFileAvailable: (statement: Statement) => Promise<unknown>;
    };
    const ensureFileAvailable = internals.ensureFileAvailable.bind(processing);
    const spy = vi.spyOn(internals, 'ensureFileAvailable').mockImplementationOnce(async statement => {
      await as(request(server()).post(`/statements/${id}/trash`)).expect(200);
      return ensureFileAvailable(statement);
    });

    await processing.processStatement(id);
    spy.mockRestore();

    const [statement] = await dataSource.query('SELECT deleted_at FROM statements WHERE id = $1', [id]);
    expect(statement.deleted_at).not.toBeNull();
    const rows = await dataSource.query('SELECT is_duplicate FROM transactions WHERE statement_id = $1', [id]);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row: { is_duplicate: boolean }) => row.is_duplicate)).toBe(true);
  });
});
