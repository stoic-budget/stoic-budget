// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccountPrivacyField } from './AccountPrivacyField';

const people = vi.hoisted(() => ({
  list: [] as { memberId: string; label: string; isSelf: boolean }[],
}));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({
  useWorkspaceMembers: () => people.list,
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useIntlayer: () =>
      autoDictionary({
        label: value('Keep its new transactions private'),
        hint: value('Hidden from the other members'),
      }),
  };
});

const me = { memberId: 'member-1', label: 'Member One', isSelf: true };
const partner = { memberId: 'member-2', label: 'Member Two', isSelf: false };

const field = (ownerMemberId: string | null, onChange = vi.fn()) =>
  render(<AccountPrivacyField form={{ ownerMemberId, keepPrivate: false }} onChange={onChange} />);

describe('AccountPrivacyField', () => {
  it('turns the setting on for the owner of the account', () => {
    people.list = [me, partner];
    const onChange = vi.fn();
    field('member-1', onChange);
    fireEvent.click(screen.getByRole('switch', { name: 'Keep its new transactions private' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('is not there when nobody else is in the workspace', () => {
    people.list = [me];
    field('member-1');
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('is not there for an account that is shared or another member’s', () => {
    people.list = [me, partner];
    field(null);
    expect(screen.queryByRole('switch')).toBeNull();
    field('member-2');
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
