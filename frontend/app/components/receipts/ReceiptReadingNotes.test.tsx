// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// The English labels as the content file has them.
vi.mock('@/app/i18n', async () => {
  const { default: content } = await import('@/app/lib/receipt-issues.content');
  const english = Object.fromEntries(
    Object.entries(content.content).map(([key, entry]) => [
      key,
      { value: (entry as unknown as { translation: Record<string, string> }).translation.en },
    ]),
  );
  return { useIntlayer: () => english, useLocale: () => ({ locale: 'en' }) };
});

import { ReceiptReadingNotes } from './ReceiptReadingNotes';

describe('ReceiptReadingNotes', () => {
  it('says in words which pages of a long scan were read', () => {
    render(<ReceiptReadingNotes issues={['missing_date', 'scan_pages_not_read:5:8']} />);

    expect(screen.getByText('Reading notes')).toBeTruthy();
    expect(screen.getByText('Only pages 1–5 of 8 were read')).toBeTruthy();
    // Other issues have their own places on the page.
    expect(screen.queryByText('no date')).toBeNull();
  });

  it('names a page that could not be read, and a second receipt in the file', () => {
    render(
      <ReceiptReadingNotes issues={['scan_page_unreadable:3', 'scan_more_than_one_receipt']} />,
    );

    expect(screen.getByText('Page 3 could not be read, so pages from 3 on are missing')).toBeTruthy();
    expect(
      screen.getByText('This PDF seems to hold more than one receipt; only the first was read'),
    ).toBeTruthy();
  });

  it('shows nothing when the reading left nothing out', () => {
    const { container } = render(<ReceiptReadingNotes issues={['Line items sum (52.00) does not match the total']} />);

    expect(container.innerHTML).toBe('');
  });
});
