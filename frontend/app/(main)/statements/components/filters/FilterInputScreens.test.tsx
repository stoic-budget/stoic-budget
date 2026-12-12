// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FiltersDrawerLabels } from './filters-drawer.types';
import { DateFilterScreen } from './FilterInputScreens';
import { DEFAULT_STATEMENT_FILTERS } from './statement-filters';

vi.mock('@/app/components/CustomDatePicker', () => ({
  default: () => <div data-testid="date-picker" />,
}));

afterEach(cleanup);

describe('DateFilterScreen', () => {
  it('keeps the date box dark-safe and rounded', () => {
    render(
      <DateFilterScreen
        filters={{ ...DEFAULT_STATEMENT_FILTERS, date: { mode: 'after', date: '2026-03-17' } }}
        labels={{ any: 'Any' } as FiltersDrawerLabels}
        datePresets={[]}
        dateModes={[{ value: 'after', label: 'After' }]}
        onUpdateFilters={vi.fn()}
      />,
    );

    const box = screen.getByTestId('date-picker').parentElement as HTMLElement;
    const rules = [...document.querySelectorAll('style')]
      .map(style => style.textContent ?? '')
      .join('')
      .split('}')
      .filter(rule => [...box.classList].some(name => rule.startsWith(`.${name}{`)))
      .join('}');

    expect(rules).toContain('background-color:var(--surface-soft)');
    expect(rules).toContain('border-radius:12px');
  });
});
