import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthHero } from './AuthHero';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ headline: 'Headline', formats: 'PDF, CSV' }),
  useLocale: () => ({ locale: 'de' }),
}));

describe('AuthHero', () => {
  it('says what the product does, once', () => {
    render(<AuthHero />);

    expect(screen.getByText('Headline')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it("shows bank lines under the reader's own category names, for the eye only", () => {
    render(<AuthHero />);

    const line = screen.getByText('SEPA LINDENHOF IMMOBILIEN MIETE');
    expect(line.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText('Miete')).toBeInTheDocument();
    expect(screen.getByText(/1\.450,00\s€/)).toBeInTheDocument();
  });
});
