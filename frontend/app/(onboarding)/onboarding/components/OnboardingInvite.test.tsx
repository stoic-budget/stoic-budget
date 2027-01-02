// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingInvite } from './OnboardingInvite';

const join = vi.hoisted(() => ({ run: vi.fn(), error: '' }));

vi.mock('../hooks/useJoinByInvitation', () => ({
  useJoinByInvitation: () => ({ join: join.run, joining: false, error: join.error }),
}));

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    toggle: { value: 'Were you invited?' },
    label: { value: 'Invitation link' },
    join: { value: 'Join' },
    invalid: { value: 'Not a link' },
    failed: { value: 'Failed' },
  }),
}));

const LINK = 'https://budget.example.com/invite/0b9d6f2e-3c1a-4e7b-9a52-6d8f1c4e7a30';

const answers = { locale: 'en' as const, timeZone: 'UTC', dateFormat: 'auto' as const, firstDayOfWeek: null };

describe('OnboardingInvite', () => {
  beforeEach(() => {
    join.run.mockReset();
    join.error = '';
  });

  it('shows only a quiet line until it is opened, then joins with what was pasted', () => {
    render(<OnboardingInvite answers={answers} />);
    expect(screen.queryByLabelText('Invitation link')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Were you invited?' }));
    expect(screen.getByRole('button', { name: 'Join' }).hasAttribute('disabled')).toBe(true);

    fireEvent.change(screen.getByLabelText('Invitation link'), { target: { value: LINK } });
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(join.run).toHaveBeenCalledWith(LINK);
  });

  it('tells what went wrong under the field', () => {
    join.error = 'Not a link';
    render(<OnboardingInvite answers={answers} />);
    fireEvent.click(screen.getByRole('button', { name: 'Were you invited?' }));
    expect(screen.getByText('Not a link')).toBeTruthy();
  });
});
