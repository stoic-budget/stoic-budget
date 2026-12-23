// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccountDeletedNote } from './AccountDeletedNote';

const params = vi.hoisted(() => ({ account: null as string | null }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: (key: string) => (key === 'account' ? params.account : null) }),
}));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ accountDeleted: 'Your account has been deleted.' }),
}));

describe('AccountDeletedNote', () => {
  it('says the account was deleted when the app lands here after deleting it (#1783)', () => {
    params.account = 'deleted';
    render(<AccountDeletedNote />);
    expect(screen.getByText('Your account has been deleted.')).toBeInTheDocument();
  });

  it('says nothing on an ordinary visit to the sign-in page', () => {
    params.account = null;
    const { container } = render(<AccountDeletedNote />);
    expect(container).toBeEmptyDOMElement();
  });
});
