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
    render(<ReceiptDateNote issues={['missing_amount', NOTE]} date="2026-07-08" onUseDate={onUseDate} />);

    expect(screen.getByTestId('receipt-date-note').textContent).toContain(
      'This date reads both ways: it was read as Jul 8, 2026, but it could also be Aug 7, 2026.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use Aug 7, 2026' }));
    expect(onUseDate).toHaveBeenCalledWith('2026-08-07');
  });

  it('is gone once the date is changed, and absent without a note', () => {
    const { rerender } = render(
      <ReceiptDateNote issues={[NOTE]} date="2026-08-07" onUseDate={() => undefined} />,
    );
    expect(screen.queryByTestId('receipt-date-note')).toBeNull();

    rerender(<ReceiptDateNote issues={['missing_amount']} date="2026-07-08" onUseDate={() => undefined} />);
    expect(screen.queryByTestId('receipt-date-note')).toBeNull();
  });

  it('has every string in all 35 languages, with its places', () => {
    const entries = Object.values(content.content) as unknown as Array<{ translation: Translations }>;
    for (const { translation } of entries) {
      expect(Object.keys(translation)).toHaveLength(35);
    }
    const [readBothWays, useOther, inboxNote] = entries.map(entry => entry.translation);
    for (const locale of Object.keys(readBothWays)) {
      expect(readBothWays[locale]).toMatch(/\{read\}[\s\S]*\{other\}/);
      expect(useOther[locale]).toContain('{other}');
      expect(inboxNote[locale]).toContain('{other}');
    }
  });
});
