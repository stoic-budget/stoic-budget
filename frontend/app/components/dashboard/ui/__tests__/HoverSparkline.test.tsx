import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { runningTotals } from '../../month-days';
import { HoverSparkline } from '../HoverSparkline';

describe('HoverSparkline', () => {
  it('says the point under the pointer and lets go of it', () => {
    const { container } = render(<HoverSparkline points={[0, 5, 9]} hints={['one', 'two', 'three']} />);
    const box = container.querySelector('.seneca-dashboard__stat-hover') as HTMLElement;
    box.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 38 }) as DOMRect;

    fireEvent.pointerMove(box, { clientX: 55 });
    expect(screen.getByRole('tooltip').textContent).toBe('two');
    const mark = container.querySelector('.seneca-dashboard__stat-mark') as HTMLElement;
    // The middle point of three, halfway along.
    expect(mark.style.left).toBe('50%');

    fireEvent.pointerLeave(box);
    expect(container.querySelector('.seneca-dashboard__stat-mark')).toBeNull();
  });

  it('leaves no residue where the money cancels out', () => {
    const days = [
      { date: '2026-03-01', income: 0, expense: 0.1, budgeted: 0 },
      { date: '2026-03-02', income: 0, expense: 0.2, budgeted: 0 },
      { date: '2026-03-03', income: 0.3, expense: 0, budgeted: 0 },
    ];
    expect(runningTotals(days, day => day.income - day.expense).at(-1)?.total).toBe(0);
  });

  it('totals the month day by day, ending at the month figure', () => {
    const days = [
      { date: '2026-03-01', income: 0, expense: 40, budgeted: 0 },
      { date: '2026-03-02', income: 100, expense: 10, budgeted: 0 },
    ];
    expect(runningTotals(days, day => day.income - day.expense).map(d => d.total)).toEqual([-40, 50]);
  });
});
