vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/** The calendar day an IANA zone shows right now, as `YYYY-MM-DD`. */
const dayIn = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

/**
 * The workspace's time zone decides "today" on the server. The zone is picked off the UTC day at
 * run time (a zone a day ahead after 10:00 UTC, a day behind before it), so the two days always
 * differ and the test cannot pass by the zone being irrelevant.
 */
describe('Workspace time zone (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let token = '';
  let workspaceId = '';
  const email = `zone-${Date.now()}@example.com`;
  const farZone = new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago';

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`).set('x-workspace-id', workspaceId);
  const patchZone = (timeZone: string) =>
    as(request(app.getHttpServer()).patch(`/workspaces/${workspaceId}`)).send({ timeZone });
  /** The first day of the commitments runway is the workspace's today. */
  const firstRunwayDay = async (): Promise<string> =>
    (await as(request(app.getHttpServer()).get('/dashboard/commitments?days=7')).expect(200)).body
      .days[0].date;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    ({ token, workspaceId } = await registerAccount(app, email, 'Member One'));
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('cuts the day the server reports in the zone the workspace was given', async () => {
    await patchZone('UTC').expect(200);
    expect(await firstRunwayDay()).toBe(dayIn('UTC'));

    await patchZone(farZone).expect(200);
    expect(dayIn(farZone)).not.toBe(dayIn('UTC'));
    expect(await firstRunwayDay()).toBe(dayIn(farZone));
  });

  it('refuses a zone that is not an IANA name', async () => {
    await patchZone('Mars/Olympus_Mons').expect(400);
    // The refused change left the zone as it was.
    expect(await firstRunwayDay()).toBe(dayIn(farZone));
  });
});
