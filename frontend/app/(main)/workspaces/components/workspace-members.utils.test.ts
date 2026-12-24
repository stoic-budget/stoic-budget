import { describe, expect, it } from 'vitest';
import content from './workspace-members-view.content';
import { filterAndSortMembers, roleChangeTexts } from './workspace-members.utils';

const members = [
  {
    id: '1',
    name: 'Zoe Barton',
    email: 'zoe@example.com',
    role: 'viewer',
    joinedAt: '2025-02-01T00:00:00.000Z',
  },
  {
    id: '2',
    name: 'Adam Smith',
    email: 'adam@example.com',
    role: 'admin',
    joinedAt: '2025-03-01T00:00:00.000Z',
  },
  {
    id: '3',
    name: 'Owner User',
    email: 'owner@example.com',
    role: 'owner',
    joinedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: '4',
    name: undefined,
    email: 'member@example.com',
    role: 'member',
    joinedAt: '2025-04-01T00:00:00.000Z',
  },
];

describe('filterAndSortMembers', () => {
  it('filters by email query case-insensitively', () => {
    const result = filterAndSortMembers(members, {
      searchEmail: 'OWNER@',
      roleFilter: 'all',
      sortBy: 'name',
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.email).toBe('owner@example.com');
  });

  it('filters by role when role filter is selected', () => {
    const result = filterAndSortMembers(members, {
      searchEmail: '',
      roleFilter: 'viewer',
      sortBy: 'name',
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.role).toBe('viewer');
  });

  it('sorts by role using workspace hierarchy', () => {
    const result = filterAndSortMembers(members, {
      searchEmail: '',
      roleFilter: 'all',
      sortBy: 'role',
    });

    expect(result.map(member => member.role)).toEqual(['owner', 'admin', 'member', 'viewer']);
  });

  it('sorts by join date with newest first', () => {
    const result = filterAndSortMembers(members, {
      searchEmail: '',
      roleFilter: 'all',
      sortBy: 'joinedAt',
    });

    expect(result.map(member => member.id)).toEqual(['4', '2', '1', '3']);
  });
});

// The dictionary itself, so the wording under test is the one people read.
const translations = (node: unknown) =>
  (node as { translation: Record<string, string> }).translation;
const en = (node: unknown) => ({ value: translations(node).en });
const texts = {
  confirms: { transferOwnership: en(content.content.confirms.transferOwnership) },
  toasts: {
    ownershipTransferred: en(content.content.toasts.ownershipTransferred),
    roleUpdated: en(content.content.toasts.roleUpdated),
  },
};

describe('roleChangeTexts (#1786)', () => {
  const member = { id: 'm-1', name: 'Member One', email: 'member-1@example.com', role: 'admin' };

  it('names the new owner and says the current owner becomes an admin', () => {
    const { confirm, done } = roleChangeTexts(member, 'owner', texts);

    expect(confirm).toBe(
      'Make Member One the owner of this workspace? You will become an admin, and only Member One will be able to give ownership back.',
    );
    expect(done).toBe('Member One is now the owner. You are an admin.');
  });

  it.each(['', '   '])('falls back to the e-mail when the name is %j', name => {
    const { done } = roleChangeTexts({ ...member, name }, 'owner', texts);
    expect(done).toBe('member-1@example.com is now the owner. You are an admin.');
  });

  it('asks nothing for an ordinary role change', () => {
    expect(roleChangeTexts(member, 'viewer', texts)).toEqual({ confirm: null, done: 'Role updated' });
  });

  it('names the person in every language', () => {
    const times = (node: unknown) =>
      Object.values(translations(node)).map(text => text.split('{name}').length - 1);
    expect(new Set(times(content.content.confirms.transferOwnership))).toEqual(new Set([2]));
    expect(new Set(times(content.content.toasts.ownershipTransferred))).toEqual(new Set([1]));
  });
});
