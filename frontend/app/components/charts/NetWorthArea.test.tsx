// @vitest-environment jsdom
import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { NetWorthArea } from './NetWorthArea';

vi.mock('recharts', async importOriginal => {
  const recharts = await importOriginal<typeof import('recharts')>();
  return {
    ...recharts,
    ResponsiveContainer: ({ children }: { children: React.ReactElement }) =>
      React.cloneElement(children, { width: 400, height: 200 } as object),
  };
});

const day = (date: string, value: number) => ({ date, value });
const draw = (values: number[], extra: { markZero?: boolean } = {}) =>
  render(
    <NetWorthArea
      points={values.map((value, index) => day(`2027-01-${String(index + 1).padStart(2, '0')}`, value))}
      positive={false}
      locale="en"
      formatValue={String}
      {...extra}
    />,
  );

describe('NetWorthArea zero line', () => {
  it('splits the line at zero when it goes below it', () => {
    const { container } = draw([300, 100, -100], { markZero: true });
    const stops = container.querySelectorAll('linearGradient stop');
    expect(stops).toHaveLength(2);
    expect(stops[0].getAttribute('offset')).toBe('0.75');
    expect(stops[1].getAttribute('stop-color')).toBe('var(--money-down)');
    expect(container.querySelector('.recharts-reference-line')).not.toBeNull();
  });

  it('paints a flat line below zero in one colour, since a gradient cannot paint it', () => {
    const { container } = draw([-500, -500, -500], { markZero: true });
    expect(container.querySelector('linearGradient')).toBeNull();
    expect(container.querySelector('.recharts-area-curve')?.getAttribute('stroke')).toBe(
      'var(--money-down)',
    );
  });

  it('paints a line that stays below zero all red', () => {
    const { container } = draw([-100, -300, -200], { markZero: true });
    expect(container.querySelector('linearGradient stop')?.getAttribute('offset')).toBe('0');
  });

  it('draws nothing extra while the line stays above zero', () => {
    const { container } = draw([300, 200, 100], { markZero: true });
    expect(container.querySelector('linearGradient')).toBeNull();
    expect(container.querySelector('.recharts-reference-line')).toBeNull();
  });

  it('leaves the line alone unless asked', () => {
    const { container } = draw([300, 100, -100]);
    expect(container.querySelector('linearGradient')).toBeNull();
  });
});
