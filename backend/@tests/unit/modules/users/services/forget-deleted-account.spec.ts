import { EmailChangeToken } from '@/entities/email-change-token.entity';
import { User } from '@/entities/user.entity';
import {
  WorkspaceInvitation,
  WorkspaceInvitationStatus,
} from '@/entities/workspace-invitation.entity';
import { forgetDeletedAccount } from '@/modules/users/services/forget-deleted-account';

/** A deleted account leaves no address behind in invitations or pending e-mail changes (#642). */
describe('forgetDeletedAccount', () => {
  const ADDRESS = 'Member-1@Example.com';
  const order: string[] = [];
  const tx = {
    findOne: vi.fn(async () => ({ id: 'user-1', email: ADDRESS })),
    delete: vi.fn(async (entity: { name: string }) => {
      order.push(`delete ${entity.name}`);
    }),
    update: vi.fn(async (entity: { name: string }) => {
      order.push(`update ${entity.name}`);
    }),
    softDelete: vi.fn(),
  };
  const manager = { transaction: (work: (m: typeof tx) => Promise<void>) => work(tx) };

  beforeEach(() => {
    vi.clearAllMocks();
    order.length = 0;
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
    expect(tx.findOne).toHaveBeenCalledWith(User, expect.objectContaining({ where: { id: 'user-1' } }));
  });
});
