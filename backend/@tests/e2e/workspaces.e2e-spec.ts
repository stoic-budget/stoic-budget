import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  accessTokenOf,
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Workspace access end to end: who can read and change a workspace, the
 * invitation lifecycle, member roles and removal. Each test builds on the
 * state the previous ones leave, as a real team would.
 */
describe('Workspaces (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `ws-owner-${stamp}@example.com`,
    member: `ws-member-${stamp}@example.com`,
    outsider: `ws-outsider-${stamp}@example.com`,
    pending: `ws-pending-${stamp}@example.com`,
    squatter: `ws-squatter-${stamp}@example.com`,
    invitee: `ws-invitee-${stamp}@example.com`,
    cfo: `ws-cfo-${stamp}@example.com`,
    second: `ws-second-${stamp}@example.com`,
    openViewer: `ws-open-viewer-${stamp}@example.com`,
    openPending: `ws-open-pending-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let member: E2eAccount;
  let outsider: E2eAccount;
  let invitationToken: string;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Workspace Owner');
    member = await registerAccount(app, emails.member, 'Workspace Member');
    outsider = await registerAccount(app, emails.outsider, 'Workspace Outsider');
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  describe('GET /workspaces', () => {
    it('lists the workspaces the user belongs to', async () => {
      const res = await as(owner, request(server()).get('/workspaces')).expect(200);
      expect(res.body.map((workspace: { id: string }) => workspace.id)).toContain(
        owner.workspaceId,
      );
    });
  });

  describe('GET /workspaces/:id', () => {
    it('returns the workspace with the caller’s role', async () => {
      const res = await as(owner, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(
        200,
      );
      expect(res.body).toMatchObject({
        id: owner.workspaceId,
        ownerId: owner.userId,
        memberRole: 'owner',
      });
    });

    it('refuses a user who is not a member', () => {
      return as(outsider, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(403);
    });

    it('requires authentication', () => {
      return request(server()).get(`/workspaces/${owner.workspaceId}`).expect(401);
    });
  });

  describe('PATCH /workspaces/:id', () => {
    it('lets the owner rename the workspace', async () => {
      const res = await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ name: 'Renamed workspace' })
        .expect(200);
      expect(res.body.name).toBe('Renamed workspace');
    });

    it('rejects an empty name', () => {
      return as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ name: '' })
        .expect(400);
    });

    // #1786: a name of spaces only is no name, and null keeps the stored one
    // (the column is NOT NULL; saving it answered 500).
    it('rejects a name of spaces only and keeps the stored name on null', async () => {
      await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ name: '   ' })
        .expect(400);
      const res = await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ name: null })
        .expect(200);
      expect(res.body.name).toBe('Renamed workspace');
    });

    it('refuses a user who is not a member', () => {
      return as(outsider, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ name: 'Hijacked' })
        .expect(403);
    });
  });

  describe('workspace profile', () => {
    it('is business until told otherwise, and remembers home', async () => {
      const before = await as(owner, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(
        200,
      );
      expect(before.body.settings?.profile).toBeUndefined();

      const res = await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ profile: 'home' })
        .expect(200);
      expect(res.body.settings.profile).toBe('home');

      const after = await as(owner, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(
        200,
      );
      expect(after.body.settings.profile).toBe('home');
    });

    it('keeps other settings when the profile changes', async () => {
      await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ processing: { merchantLearning: false } })
        .expect(200);
      const res = await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ profile: 'business' })
        .expect(200);
      expect(res.body.settings.profile).toBe('business');
      expect(res.body.settings.processing.merchantLearning).toBe(false);
    });

    it('rejects a profile it does not know', () => {
      return as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ profile: 'shop' })
        .expect(400);
    });

    it('starts a new workspace in the chosen profile', async () => {
      const res = await as(owner, request(server()).post('/workspaces'))
        .send({ name: `Home ${stamp}`, profile: 'home' })
        .expect(201);
      expect(res.body.settings.profile).toBe('home');
    });
  });

  describe('invitations', () => {
    it('invites a user by email', async () => {
      const res = await as(
        owner,
        request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
      )
        .send({ email: member.email, role: 'member' })
        .expect(201);
      expect(res.body.invitation).toMatchObject({ email: member.email, status: 'pending' });
      invitationToken = res.body.invitation.token;
      expect(invitationToken).toEqual(expect.any(String));
    });

    it('rejects an invalid email', () => {
      return as(owner, request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
        .send({ email: 'not-an-email' })
        .expect(400);
    });

    it('refreshes a pending invitation instead of creating a second one', async () => {
      const res = await as(
        owner,
        request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
      )
        .send({ email: member.email, role: 'member' })
        .expect(201);
      invitationToken = res.body.invitation.token;

      const list = await as(
        owner,
        request(server()).get(`/workspaces/${owner.workspaceId}/invitations`),
      ).expect(200);
      const forMember = list.body.filter(
        (invitation: { email: string }) => invitation.email === member.email,
      );
      expect(forMember).toHaveLength(1);
    });

    it('hides invitations from users who are not members', () => {
      return as(
        outsider,
        request(server()).get(`/workspaces/${owner.workspaceId}/invitations`),
      ).expect(403);
    });

    it('refuses an invitation accepted by a different account', () => {
      return as(
        outsider,
        request(server()).post(`/workspaces/invitations/${invitationToken}/accept`),
      ).expect(403);
    });

    it('adds the invited user when they accept', async () => {
      const res = await as(
        member,
        request(server()).post(`/workspaces/invitations/${invitationToken}/accept`),
      ).expect(200);
      expect(res.body.workspaceId).toBe(owner.workspaceId);

      const workspace = await as(
        member,
        request(server()).get(`/workspaces/${owner.workspaceId}`),
      ).expect(200);
      expect(workspace.body.memberRole).toBe('member');
    });

    it('lets an accepted invitation be accepted again while still a member', async () => {
      await as(
        member,
        request(server()).post(`/workspaces/invitations/${invitationToken}/accept`),
      ).expect(200);
    });

    it('refuses to invite anyone as owner: ownership moves only by transfer', async () => {
      await as(owner, request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
        .send({ email: emails.squatter, role: 'owner' })
        .expect(400);
    });

    it('never makes an owner out of an owner-role invitation already stored', async () => {
      const squatter = await registerAccount(app, emails.squatter, 'Would-be Owner');
      const invite = await as(
        owner,
        request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
      )
        .send({ email: emails.squatter, role: 'admin' })
        .expect(201);
      // An invitation written before the contract refused `owner`.
      await dataSource.query(`UPDATE workspace_invitations SET role = 'owner' WHERE id = $1`, [
        invite.body.invitation.id,
      ]);

      await as(
        squatter,
        request(server()).post(`/workspaces/invitations/${invite.body.invitation.token}/accept`),
      ).expect(400);
      await as(squatter, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(403);
    });

    it('rejects inviting someone who is already a member', () => {
      return as(owner, request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
        .send({ email: member.email })
        .expect(409);
    });

    it('lets the owner revoke a pending invitation', async () => {
      const invite = await as(
        owner,
        request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
      )
        .send({ email: emails.pending })
        .expect(201);

      await as(
        owner,
        request(server()).delete(
          `/workspaces/${owner.workspaceId}/invitations/${invite.body.invitation.id}`,
        ),
      ).expect(200);

      const list = await as(
        owner,
        request(server()).get(`/workspaces/${owner.workspaceId}/invitations`),
      ).expect(200);
      expect(list.body.map((invitation: { email: string }) => invitation.email)).not.toContain(
        emails.pending,
      );
    });
  });

  describe('member roles', () => {
    it('lets the owner change a member’s role', async () => {
      const res = await as(
        owner,
        request(server()).patch(`/workspaces/${owner.workspaceId}/members/${member.userId}/role`),
      )
        .send({ role: 'viewer' })
        .expect(200);
      expect(res.body.role).toBe('viewer');
    });

    it('rejects an unknown role', () => {
      return as(
        owner,
        request(server()).patch(`/workspaces/${owner.workspaceId}/members/${member.userId}/role`),
      )
        .send({ role: 'superuser' })
        .expect(400);
    });

    it('refuses role changes by a member who is not an admin, saying what was refused', async () => {
      const res = await as(
        member,
        request(server()).patch(`/workspaces/${owner.workspaceId}/members/${owner.userId}/role`),
      )
        .send({ role: 'viewer' })
        .expect(403);
      expect(res.body.error.code).toBe('WORKSPACE_ADMIN_REQUIRED_TO_MANAGE_MEMBERS');
    });
  });

  /**
   * The toggles are the whole point of the `member` role, and the viewer role
   * is worth nothing if it can still write. Both used to be broken: a missing
   * toggle read as "allowed", so a viewer could edit, and the category toggle
   * was never consulted because the guard asked for an admin first.
   */
  describe('member permissions', () => {
    const asWorkspace = (account: E2eAccount, req: request.Test) =>
      as(account, req).set('x-workspace-id', owner.workspaceId);

    beforeAll(async () => {
      await as(
        owner,
        request(server()).patch(`/workspaces/${owner.workspaceId}/members/${member.userId}/role`),
      )
        .send({ role: 'member' })
        .expect(200);
    });

    it('gives a member nothing until a toggle says so', async () => {
      await as(
        owner,
        request(server()).patch(
          `/workspaces/${owner.workspaceId}/members/${member.userId}/permissions`,
        ),
      )
        .send({ permissions: { canEditStatements: true } })
        .expect(200);

      await asWorkspace(member, request(server()).post('/categories'))
        .send({ name: `no-toggle-${stamp}`, type: 'expense' })
        .expect(403);
    });

    it('lets the member create a category once canEditCategories is on', async () => {
      const res = await as(
        owner,
        request(server()).patch(
          `/workspaces/${owner.workspaceId}/members/${member.userId}/permissions`,
        ),
      )
        .send({ permissions: { canEditStatements: true, canEditCategories: true } })
        .expect(200);
      expect(res.body.permissions).toMatchObject({ canEditCategories: true });

      await asWorkspace(member, request(server()).post('/categories'))
        .send({ name: `with-toggle-${stamp}`, type: 'expense' })
        .expect(201);
    });

    it('refuses permission changes from the member themselves', () => {
      return as(
        member,
        request(server()).patch(
          `/workspaces/${owner.workspaceId}/members/${member.userId}/permissions`,
        ),
      )
        .send({ permissions: { canEditCategories: true } })
        .expect(403);
    });

    it('keeps a viewer read-only even with every toggle in the row', async () => {
      await as(
        owner,
        request(server()).patch(`/workspaces/${owner.workspaceId}/members/${member.userId}/role`),
      )
        .send({ role: 'viewer' })
        .expect(200);

      // Changing the role clears the toggles, so put them back behind the API's
      // back: the rule under test is that the role wins over the column, not
      // that the column happens to be empty.
      await dataSource.query(
        `UPDATE workspace_members
         SET permissions = '{"canEditStatements":true,"canEditCategories":true}'::jsonb
         WHERE workspace_id = $1 AND user_id = $2`,
        [owner.workspaceId, member.userId],
      );

      await asWorkspace(member, request(server()).get('/categories')).expect(200);
      await asWorkspace(member, request(server()).post('/categories'))
        .send({ name: `viewer-${stamp}`, type: 'expense' })
        .expect(403);
    });

    it('has no toggles to set on a viewer', () => {
      return as(
        owner,
        request(server()).patch(
          `/workspaces/${owner.workspaceId}/members/${member.userId}/permissions`,
        ),
      )
        .send({ permissions: { canEditCategories: true } })
        .expect(400);
    });

    it('lets the owner create a goal and export a report', async () => {
      await asWorkspace(owner, request(server()).post('/goals'))
        .send({ name: `goal-${stamp}`, targetAmount: 1000, currency: 'EUR' })
        .expect(201);

      // Only the guard is under test here; the export itself may still fail on
      // an empty workspace, and that is not a permission problem.
      await asWorkspace(owner, request(server()).post('/reports/workspace-export'))
        .send({ format: 'csv' })
        .expect(res => {
          if (res.status === 403) {
            throw new Error('report export is forbidden for the workspace owner');
          }
        });
    });
  });

  describe('removing members', () => {
    it('refuses to remove the owner', () => {
      return as(
        owner,
        request(server()).delete(`/workspaces/${owner.workspaceId}/members/${owner.userId}`),
      ).expect(403);
    });

    it('lets the owner remove a member, who then loses access', async () => {
      await as(
        owner,
        request(server()).delete(`/workspaces/${owner.workspaceId}/members/${member.userId}`),
      ).expect(200);

      await as(member, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(403);
    });

    it('does not let a removed member back in with the invitation they accepted', async () => {
      await as(
        member,
        request(server()).post(`/workspaces/invitations/${invitationToken}/accept`),
      ).expect(400);
      await as(member, request(server()).post('/workspaces/invitations/accept'))
        .send({ token: invitationToken })
        .expect(400);

      await as(member, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(403);
    });
  });

  /**
   * `GET /workspaces/me` without a workspace named answers about the caller's home
   * workspace. A viewer who joined by invitation has the inviter's workspace as home, so the open
   * invitation links there must not reach them: with one in hand, and an
   * account renamed to the invitee's address, they could accept it.
   */
  describe('open invitations of the home workspace', () => {
    let invitee: E2eAccount;
    let cfoToken: string;

    beforeAll(async () => {
      const invite = await as(
        owner,
        request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
      )
        .send({ email: emails.invitee, role: 'viewer' })
        .expect(201);
      const registered = await request(server())
        .post('/auth/register')
        .send({
          email: emails.invitee,
          password: 'Test123!@#',
          name: 'Invited Viewer',
          invitationToken: invite.body.invitation.token,
        })
        .expect(201);
      invitee = {
        email: emails.invitee,
        token: accessTokenOf(registered),
        userId: registered.body.user.id,
        workspaceId: owner.workspaceId,
      };
      await as(
        invitee,
        request(server()).post(`/workspaces/invitations/${invite.body.invitation.token}/accept`),
      ).expect(200);

      const cfoInvite = await as(
        owner,
        request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
      )
        .send({ email: emails.cfo, role: 'admin' })
        .expect(201);
      cfoToken = cfoInvite.body.invitation.token;
    });

    it('lists them, with their links, to the owner', async () => {
      const res = await as(owner, request(server()).get('/workspaces/me')).expect(200);
      const cfo = res.body.invitations.find(
        (invitation: { email: string }) => invitation.email === emails.cfo,
      );
      expect(cfo).toMatchObject({ token: cfoToken, link: expect.stringContaining(cfoToken) });
    });

    it('keeps them from a viewer whose home it is', async () => {
      const res = await as(invitee, request(server()).get('/workspaces/me')).expect(200);
      expect(res.body.workspace.id).toBe(owner.workspaceId);
      expect(res.body.invitations).toEqual([]);
      expect(JSON.stringify(res.body)).not.toContain(cfoToken);
    });

    it('does not let the viewer take the invitee’s address to accept it', async () => {
      await as(invitee, request(server()).put(`/users/${invitee.userId}`))
        .send({ email: emails.cfo })
        .expect(400);
      await as(
        invitee,
        request(server()).post(`/workspaces/invitations/${cfoToken}/accept`),
      ).expect(403);
    });
  });

  /** `/workspaces/me` and the routes without an id follow the workspace the app has open (#1778). */
  describe('the open workspace', () => {
    let secondId: string;
    const invitationsOf = async (workspaceId: string) => {
      const res = await as(
        owner,
        request(server()).get(`/workspaces/${workspaceId}/invitations`),
      ).expect(200);
      return res.body.map((invitation: { email: string }) => invitation.email);
    };

    beforeAll(async () => {
      const res = await as(owner, request(server()).post('/workspaces'))
        .send({ name: `Second ${stamp}` })
        .expect(201);
      secondId = res.body.id;
    });

    it('lists the members of the open workspace, not those of the home one', async () => {
      const res = await as(owner, request(server()).get('/workspaces/me'))
        .set('X-Workspace-Id', secondId)
        .expect(200);
      expect(res.body.workspace.id).toBe(secondId);
      expect(res.body.members.map((m: { id: string }) => m.id)).toEqual([owner.userId]);
    });

    it('answers the home workspace when no workspace is named', async () => {
      const res = await as(owner, request(server()).get('/workspaces/me')).expect(200);
      expect(res.body.workspace.id).toBe(owner.workspaceId);
    });

    it('invites into the open workspace', async () => {
      await as(owner, request(server()).post('/workspaces/invitations'))
        .set('X-Workspace-Id', secondId)
        .send({ email: emails.second, role: 'member' })
        .expect(201);
      expect(await invitationsOf(secondId)).toContain(emails.second);
      expect(await invitationsOf(owner.workspaceId)).not.toContain(emails.second);
    });

    it('keeps its invitation links from a viewer of it, whose home is elsewhere', async () => {
      const invite = await as(owner, request(server()).post(`/workspaces/${secondId}/invitations`))
        .send({ email: emails.openViewer, role: 'viewer' })
        .expect(201);
      const viewer = await registerAccount(app, emails.openViewer, 'Open Viewer');
      await as(
        viewer,
        request(server()).post(`/workspaces/invitations/${invite.body.invitation.token}/accept`),
      ).expect(200);
      const pending = await as(owner, request(server()).post(`/workspaces/${secondId}/invitations`))
        .send({ email: emails.openPending, role: 'member' })
        .expect(201);
      const pendingToken: string = pending.body.invitation.token;

      const seen = await as(viewer, request(server()).get('/workspaces/me'))
        .set('X-Workspace-Id', secondId)
        .expect(200);
      expect(seen.body.workspace.id).toBe(secondId);
      expect(seen.body.invitations).toEqual([]);
      expect(JSON.stringify(seen.body)).not.toContain(pendingToken);

      const ownerView = await as(owner, request(server()).get('/workspaces/me'))
        .set('X-Workspace-Id', secondId)
        .expect(200);
      expect(JSON.stringify(ownerView.body)).toContain(pendingToken);
    });

    it('refuses a workspace the caller is not a member of', async () => {
      await as(outsider, request(server()).get('/workspaces/me'))
        .set('X-Workspace-Id', owner.workspaceId)
        .expect(403);
      await as(outsider, request(server()).post('/workspaces/invitations'))
        .set('X-Workspace-Id', owner.workspaceId)
        .send({ email: emails.second, role: 'member' })
        .expect(403);
    });
  });
});
