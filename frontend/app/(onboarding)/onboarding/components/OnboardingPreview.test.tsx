// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OnboardingData } from '../useOnboardingWizard';
import { OnboardingPreview } from './OnboardingPreview';

// Menu labels are the dictionary keys themselves.
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ nav: new Proxy({}, { get: (_target, key) => String(key) }) }),
}));
vi.mock('../lib/useOnboardingText', () => ({ useOnboardingText: () => () => 'text' }));

const data = {
  workspaceName: 'Member One home',
  workspaceCurrency: 'EUR',
  profile: 'business',
  locale: 'en',
} as OnboardingData;

describe('OnboardingPreview: the menu of the new workspace', () => {
  it('shows the pages and leaves the trash out', () => {
    render(<OnboardingPreview stepKey="workspace" data={data} />);

    const rows = screen.getAllByRole('listitem').map(row => row.textContent);
    expect(rows).toContain('payees');
    expect(rows).not.toContain('trash');
  });
});
