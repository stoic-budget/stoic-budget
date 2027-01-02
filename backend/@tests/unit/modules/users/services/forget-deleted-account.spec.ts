import { EmailChangeToken } from '@/entities/email-change-token.entity';
import { User } from '@/entities/user.entity';
import {
  WorkspaceInvitation,
  WorkspaceInvitationStatus,
} from '@/entities/workspace-invitation.entity';
import { WorkspaceMember, WorkspaceRole } from '@/entities/workspace-member.entity';
import { Logger } from '@nestjs/common';
import { Not } from 'typeorm';
import { forgetDeletedAccount } from '@/modules/users/services/forget-deleted-account';

/** A deleted account leaves no address behind in invitations or pending e-mail changes (#642). */
describe('forgetDeletedAccount', () => {
  const ADDRESS = 'Member-1@Example.com';
  const order: string[] = [];
  const tx = {
    delete: vi.fn(async (entity: { name: string }) => {
      order.push(`delete ${entity.name}`);
    }),
    update: vi.fn(async (entity: { name: string }) => {
      order.push(`update ${entity.name}`);
    }),
    softDelete: vi.fn(async () => {
      order.push('softDelete');
    }),
    query: vi.fn(async () => []),
  };
  const manager = {
    findOne: vi.fn(async () => ({ id: 'user-1', email: ADDRESS })),
    // The audit redaction, after the commit, finds one row per match (its SQL is
    // tested against Postgres).
    query: vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE audit_events')) order.push('redact');
      return [{ id: 'event-1' }];
    }),
    update: vi.fn(async () => undefined),
    transaction: (work: (m: typeof tx) => Promise<void>) => work(tx),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    order.length = 0;
  });

  it('takes the person out of every workspace they were in, but keeps an owner row (#1779)', async () => {
    await forgetDeletedAccount(manager as never, 'user-1');

    expect(tx.delete).toHaveBeenCalledWith(WorkspaceMember, {
      userId: 'user-1',
      role: Not(WorkspaceRole.OWNER),
    });
  });

  it('checks the memberships left right after they go, and a refusal stops the deletion (#1877)', async () => {
    const refusal = new Error('owns a workspace now');
    const check = vi.fn(async () => {
      order.push('check');
      throw refusal;
    });

    await expect(forgetDeletedAccount(manager as never, 'user-1', check)).rejects.toBe(refusal);

    expect(check).toHaveBeenCalledWith(tx);
    expect(order.indexOf('check')).toBe(order.indexOf('delete WorkspaceMember') + 1);
    expect(order).not.toContain('update User');
    expect(tx.softDelete).not.toHaveBeenCalled();
    // The trail keeps its addresses: the redaction runs only after a commit.
    expect(order).not.toContain('redact');
    expect(manager.query).not.toHaveBeenCalled();
    expect(tx.query).not.toHaveBeenCalled();
  });

  it('deletes the pending invitations sent to the address, whatever its case', async () => {
    await forgetDeletedAccount(manager as never, 'user-1');

    const call = tx.delete.mock.calls.find(([entity]) => entity === WorkspaceInvitation) as unknown[];
    expect(call).toBeDefined();
    const where = call[1] as { email: { getSql: (alias: string) => string; objectLiteralParameters: unknown }; status: string };
    expect(where.status).toBe(WorkspaceInvitationStatus.PENDING);
    expect(where.email.getSql('email')).toBe('LOWER(TRIM(email)) = :email');
    expect(where.email.objectLiteralParameters).toEqual({ email: 'member-1@example.com' });
    // Read before the address is replaced on the user row.
    expect(order.indexOf('delete WorkspaceInvitation')).toBeLessThan(order.indexOf('update User'));
  });

  it('redacts the accepted invitations to the address, keeping the rows', async () => {
    await forgetDeletedAccount(manager as never, 'user-1');

    const call = tx.update.mock.calls.find(([entity]) => entity === WorkspaceInvitation) as unknown[];
    expect(call).toBeDefined();
    const where = call[1] as { email: { getSql: (alias: string) => string; objectLiteralParameters: unknown }; status: string };
    expect(where.status).toBe(WorkspaceInvitationStatus.ACCEPTED);
    expect(where.email.getSql('email')).toBe('LOWER(TRIM(email)) = :email');
    expect(where.email.objectLiteralParameters).toEqual({ email: 'member-1@example.com' });
    // Only the address changes: status, acceptedAt and invitedById are left alone.
    const changes = call[2] as Record<string, unknown>;
    expect(Object.keys(changes)).toEqual(['email']);
    expect(changes.email).toMatch(/^deleted:[0-9a-f-]{36}$/);
    expect(JSON.stringify(changes)).not.toContain('example.com');
    expect(order.indexOf('update WorkspaceInvitation')).toBeLessThan(order.indexOf('update User'));
  });

  it("deletes the account's pending e-mail changes", async () => {
    await forgetDeletedAccount(manager as never, 'user-1');

    expect(tx.delete).toHaveBeenCalledWith(EmailChangeToken, { userId: 'user-1' });
    expect(manager.findOne).toHaveBeenCalledWith(User, expect.objectContaining({ where: { id: 'user-1' } }));
  });

  it('redacts the audit trail after the commit, matching the old address and the account id', async () => {
    const returned = await forgetDeletedAccount(manager as never, 'user-1');

    const sql = manager.query.mock.calls.map(call => String(call[0]));
    expect(sql.some(text => text.includes('actor_id = $1::uuid'))).toBe(true);
    const byAddress = manager.query.mock.calls.find(([text]) =>
      String(text).includes("lower(btrim(meta ->> 'email')) = $1"),
    ) as unknown[];
    expect(byAddress[1]).toEqual(['member-1@example.com', expect.any(String)]);
    const userUpdate = tx.update.mock.calls.find(([entity]) => entity === User) as unknown[];
    const placeholder = (userUpdate[2] as { email: string }).email;
    expect(returned).toBe(placeholder);
    const updates = manager.query.mock.calls.filter(([text]) =>
      String(text).includes('UPDATE audit_events'),
    );
    expect(updates).toHaveLength(4);
    // The account's own placeholder, never the address.
    for (const [, params] of updates as unknown as Array<[string, unknown[]]>) {
      expect(params[1]).toBe(placeholder);
      expect(JSON.stringify(params)).not.toContain('example.com');
    }
    // Only after the transaction, in its own short statements: inside it, its row
    // locks deadlocked with a workspace deletion's cascade.
    expect(order.indexOf('redact')).toBeGreaterThan(order.indexOf('softDelete'));
    expect(tx.query).not.toHaveBeenCalled();
    // The old address is noted with the deletion, and forgotten once the trail is clean.
    expect((userUpdate[2] as { pendingRedactionAddress: string }).pendingRedactionAddress).toBe(
      ADDRESS,
    );
    expect(manager.update).toHaveBeenCalledWith(User, 'user-1', { pendingRedactionAddress: null });
  });

  it('keeps a committed deletion when the redaction fails, and logs it', async () => {
    manager.query.mockRejectedValueOnce(new Error('deadlock detected'));
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(forgetDeletedAccount(manager as never, 'user-1')).resolves.toMatch(/^deleted:/);

    expect(tx.softDelete).toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('Account user-1 deleted'));
    expect(JSON.stringify(logged.mock.calls)).not.toContain('example.com');
    logged.mockRestore();
  });
});
