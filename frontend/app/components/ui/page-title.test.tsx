import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { joinSummary, PageTitle } from './page-title';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    nav: { dashboard: 'Dashboard', budgets: 'Budgets', review: 'Review' },
    breadcrumbs: { home: 'Home', label: { value: 'Breadcrumb' } },
  }),
}));

describe('PageTitle', () => {
  it('names the page as its sidebar row does, and nothing else', () => {
    const { container } = render(<PageTitle path="/budgets" />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Budgets');
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('.seneca-page-title__summary')).toBeNull();
  });

  it('leaves the way back to the sidebar: a top page has no breadcrumbs', () => {
    render(<PageTitle path="/budgets" />);

    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('puts the summary beside the heading, outside it', () => {
    const { container } = render(<PageTitle path="/review" summary="Receipts · Uncategorized" />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Review');
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('.seneca-page-title__summary')?.textContent).toBe(
      'Receipts · Uncategorized',
    );
  });
});

describe('joinSummary', () => {
  it('leaves out what is not in force and is empty when nothing is', () => {
    expect(joinSummary(['Paid', false, '', '  ', null, undefined, 'Invoice'])).toBe(
      'Paid · Invoice',
    );
    expect(joinSummary([false, null])).toBeUndefined();
  });
});
