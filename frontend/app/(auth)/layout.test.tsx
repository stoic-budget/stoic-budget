import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AuthLayout from './AuthLayout';
import AuthRootLayout from './layout';

// framer-motion reads the OS setting once per module and keeps the answer, so this
// file checks only the OS-on case; the default slide is framer's own behaviour.
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('auth pages with the OS "reduce motion" setting', () => {
  it('fade the form in place instead of sliding it', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((media: string) => ({
        // framer asks for the boolean form, "(prefers-reduced-motion)", which a browser
        // matches whenever the setting is "reduce".
        matches: media.includes('prefers-reduced-motion'),
        media,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    );

    render(
      <AuthRootLayout>
        <AuthLayout sideContent={<span>Side panel</span>}>
          <span>Sign-in form</span>
        </AuthLayout>
      </AuthRootLayout>,
    );

    const panel = screen.getByText('Sign-in form').parentElement as HTMLElement;
    // Well inside the 0.5 s slide: without reduced motion it would still be moving.
    await waitFor(() => expect(panel.style.transform).toBe('none'), { timeout: 150 });
  });
});
