// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportPreview } from './ReportPreview';

const columns = ['Group', 'Category', 'Amount'];

const show = (section: { rows: Array<Array<string | number>>; total?: Array<string | number> }) =>
  render(
    <ReportPreview
      data={{
        title: 'Report',
        subtitle: 'Period',
        sections: [{ columns, ...section }],
        truncated: false,
      }}
      loading={false}
      error={null}
    />,
  );

const alignOf = (text: string) => getComputedStyle(screen.getByText(text).closest('td, th')!).textAlign;

describe('ReportPreview alignment', () => {
  it('reads names from the left and lines figures up on the right', () => {
    show({ rows: [['Office', 'Rent', 1450]] });

    expect(alignOf('Category')).toBe('left');
    expect(alignOf('Rent')).toBe('left');
    expect(alignOf('Amount')).toBe('right');
  });

  it('keeps the total on the right in a section with no rows', () => {
    render(
      <ReportPreview
        data={{
          title: 'P&L',
          subtitle: 'Period',
          sections: [
            { title: 'Revenue', columns, rows: [], total: ['Total revenue', '', 0] },
            { title: 'Expenses', columns, rows: [['Office', 'Rent', 1450]] },
          ],
          truncated: false,
        }}
        loading={false}
        error={null}
      />,
    );

    expect(getComputedStyle(screen.getByText('0').closest('td')!).textAlign).toBe('right');
  });

  it('treats a figure with no exchange rate as a figure', () => {
    show({ rows: [['Office', 'Rent', '—']] });

    expect(alignOf('Amount')).toBe('right');
  });
});
