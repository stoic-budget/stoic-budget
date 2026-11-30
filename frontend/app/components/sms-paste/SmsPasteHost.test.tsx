import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSmsPaste } from '@/app/lib/sms-paste';
import { SmsPasteHost } from './SmsPasteHost';

const route = vi.hoisted(() => ({ pathname: '/review' }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock('react-hot-toast', () => ({ default: Object.assign(toast, { dismiss: vi.fn() }) }));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'member-1' } }) }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => new Proxy({}, { get: (_target, key) => ({ value: String(key) }) }),
}));
vi.mock('next/dynamic', () => ({
  default: () => (props: { initialText: string }) => <p>dialog: {props.initialText}</p>,
}));

// An invented message in the shape banks send them.
const MESSAGE = 'Rs.450.00 debited from A/c XX0001 at ACME Store';

function paste(text: string, target: EventTarget = document.body) {
  const event = new Event('paste', { bubbles: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
  act(() => {
    target.dispatchEvent(event);
  });
}

describe('SmsPasteHost', () => {
  beforeEach(() => {
    toast.mockReset();
    route.pathname = '/review';
  });

  it('opens the dialog with the text it was asked to open with', () => {
    render(<SmsPasteHost />);
    act(() => openSmsPaste(MESSAGE));
    expect(screen.getByText(`dialog: ${MESSAGE}`)).toBeTruthy();
  });

  it('keeps an open dialog when asked to open again', () => {
    render(<SmsPasteHost />);
    act(() => openSmsPaste(MESSAGE));
    act(() => openSmsPaste('Another message'));
    expect(screen.getByText(`dialog: ${MESSAGE}`)).toBeTruthy();
  });

  it('offers a bank message pasted on a transactions page', () => {
    render(<SmsPasteHost />);
    paste(MESSAGE);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('stays quiet for other text, inside a field, and on other pages', () => {
    const { unmount } = render(<SmsPasteHost />);
    paste('Lunch on Friday');
    const field = document.createElement('input');
    document.body.appendChild(field);
    paste(MESSAGE, field);
    unmount();
    route.pathname = '/dashboard';
    render(<SmsPasteHost />);
    paste(MESSAGE);
    expect(toast).not.toHaveBeenCalled();
  });
});
