import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MonthBars } from './MonthBars';

vi.mock('@/app/i18n', () => ({ useLocale: () => ({ locale: 'en' }) }));

const MONTHS = [{ month: '2026-06', value: 120 }];

describe('MonthBars', () => {
  it('names the month at once, with the amount redactable', async () => {
    render(<MonthBars months={MONTHS} currency="EUR" tone="red" onSelect={vi.fn()} />);
    const bar = screen.getByRole('button');
    expect(bar.getAttribute('title')).toBeNull();
    fireEvent.mouseOver(bar);
    // Well under the second the browser holds a native title back.
    const tip = await screen.findByRole('tooltip', {}, { timeout: 80 });
    expect(tip.textContent).toBe('June 2026: €120.00');
    expect(tip.querySelector('.seneca-private')?.textContent).toBe('€120.00');
  });
});
