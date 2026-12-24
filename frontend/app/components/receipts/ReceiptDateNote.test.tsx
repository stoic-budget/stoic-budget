// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import content from './receipt-date-note.content';

type Translations = Record<string, string>;

vi.mock('@/app/i18n', async () => {
  const { default: dictionary } = await vi.importActual<{ default: typeof content }>(
    './receipt-date-note.content',
  );
  const english = Object.fromEntries(
    Object.entries(dictionary.content).map(([key, entry]) => [
      key,
      { value: (entry as unknown as { translation: Translations }).translation.en },
    ]),
  );
  return { useIntlayer: () => english, useLocale: () => ({ locale: 'en' }) };
});

import { ReceiptDateNote } from './ReceiptDateNote';

const NOTE = 'date_order_guessed:2026-07-08:2026-08-07';

describe('ReceiptDateNote', () => {
  it('says both readings in words and takes the other one on a click', () => {
    const onUseDate = vi.fn();
    render(
      <ReceiptDateNote
        issues={['missing_amount', NOTE]}
        date="2026-07-08"
        onUseDate={onUseDate}
        onConfirm={() => undefined}
      />,
    );

    expect(screen.getByTestId('receipt-date-note').textContent).toContain(
      'This date reads both ways: it was read as July 8, 2026, but it could also be August 7, 2026.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use August 7, 2026' }));
    expect(onUseDate).toHaveBeenCalledWith('2026-08-07');
  });

  it('puts the note away when the date read is confirmed', () => {
    const onConfirm = vi.fn();
    const { rerender } = render(
      <ReceiptDateNote issues={[NOTE]} date="2026-07-08" onUseDate={() => undefined} onConfirm={onConfirm} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Date is right' }));
    expect(onConfirm).toHaveBeenCalledWith('2026-07-08');

    rerender(
      <ReceiptDateNote
        issues={[NOTE]}
        date="2026-07-08"
        confirmed="2026-07-08"
        onUseDate={() => undefined}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.queryByTestId('receipt-date-note')).toBeNull();
  });

  it.each(['dmy', 'mdy'])('says both dates with the month in words whatever date format is picked (%s)', dateFormat => {
    window.localStorage.setItem('user', JSON.stringify({ dateFormat }));
    render(<ReceiptDateNote issues={[NOTE]} date="2026-07-08" onUseDate={() => undefined} onConfirm={() => undefined} />);

    const text = screen.getByTestId('receipt-date-note').textContent ?? '';
    expect(text).toContain('July 8, 2026');
    expect(text).toContain('August 7, 2026');
    expect(text).not.toMatch(/\d{2}[./]\d{2}[./]\d{4}/);
    window.localStorage.removeItem('user');
  });

  it('is gone once the date is changed, and absent without a note', () => {
    const { rerender } = render(
      <ReceiptDateNote issues={[NOTE]} date="2026-08-07" onUseDate={() => undefined} onConfirm={() => undefined} />,
    );
    expect(screen.queryByTestId('receipt-date-note')).toBeNull();

    rerender(
      <ReceiptDateNote
        issues={['missing_amount']}
        date="2026-07-08"
        onUseDate={() => undefined}
        onConfirm={() => undefined}
      />,
    );
    expect(screen.queryByTestId('receipt-date-note')).toBeNull();
  });

  it('has every string in all 35 languages, with its places', () => {
    const strings = content.content as unknown as Record<string, { translation: Translations }>;
    for (const { translation } of Object.values(strings)) {
      expect(Object.keys(translation)).toHaveLength(35);
    }
    const [readBothWays, useOther, inboxNote] = ['readBothWays', 'useOther', 'inboxNote'].map(
      key => strings[key].translation,
    );
    for (const locale of Object.keys(readBothWays)) {
      expect(readBothWays[locale]).toMatch(/\{read\}[\s\S]*\{other\}/);
      expect(useOther[locale]).toContain('{other}');
      expect(inboxNote[locale]).toContain('{other}');
    }
  });
});
