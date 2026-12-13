import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { CategorizationRule } from '../../src/entities/categorization-rule.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * #1362: a rule aimed at a deleted category stayed on and "applied" with no
 * effect. Deleting the category takes it out of the workspace's rules (the
 * jsonb lookup runs on real Postgres here), and a rule left with nothing to do
 * is switched off. Another workspace's rules are not touched.
 */
describe('Rules after their category is deleted (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = [`rule-cat-a-${stamp}@example.com`, `rule-cat-b-${stamp}@example.com`];
  let owner: E2eAccount;
  let stranger: E2eAccount;
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails[0], 'Member One');
    stranger = await registerAccount(app, emails[1], 'Member Two');
  });

  afterAll(async () => {
    for (const email of emails) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('takes the category out of the rules, and switches off a rule left doing nothing', async () => {
    const server = app.getHttpServer();
    const pets = await as(owner, request(server).post('/categories'))
      .send({ name: 'Pets', type: 'expense' })
      .expect(201);
    const petsId = pets.body.id as string;
    const rules = dataSource.getRepository(CategorizationRule);
    const conditions = [{ field: 'counterparty_name', operator: 'contains', value: 'ACME Kiosk' }];
    const save = (account: E2eAccount, name: string, result: CategorizationRule['result']) =>
      rules.save(
        rules.create({
          userId: account.userId,
          workspaceId: account.workspaceId,
          name,
          conditions: conditions as never,
          result,
          isActive: true,
          priority: 0,
        }),
      );
    const onlyFiles = await save(owner, 'Kiosk is pets', { categoryId: petsId });
    const alsoComments = await save(owner, 'Kiosk gets a note', {
      categoryId: petsId,
      comment: 'for the cat',
    });
    const otherWorkspace = await save(stranger, 'Not theirs', { categoryId: petsId });

    await as(owner, request(server).delete(`/categories/${petsId}`)).expect(200);

    await vi.waitFor(
      async () => {
        const after = await rules.findOneByOrFail({ id: onlyFiles.id });
        expect(after).toMatchObject({ isActive: false, result: {} });
      },
      { timeout: 5000 },
    );
    expect(await rules.findOneByOrFail({ id: alsoComments.id })).toMatchObject({
      isActive: true,
      result: { comment: 'for the cat' },
    });
    expect((await rules.findOneByOrFail({ id: alsoComments.id })).result.categoryId).toBeUndefined();
    expect(await rules.findOneByOrFail({ id: otherWorkspace.id })).toMatchObject({
      isActive: true,
      result: { categoryId: petsId },
    });
  });
});
