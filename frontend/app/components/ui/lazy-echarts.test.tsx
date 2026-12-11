import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LazyECharts } from './lazy-echarts';

vi.mock('next/dynamic', () => ({
  default: () => (props: { option: unknown }) => <pre>{JSON.stringify(props.option)}</pre>,
}));

describe('LazyECharts', () => {
  afterEach(() => {
    document.body.style.fontFamily = '';
  });

  it("draws the chart's labels in the page's font", () => {
    document.body.style.fontFamily = 'Geist';

    render(<LazyECharts option={{ series: [] }} />);

    expect(screen.getByText(/"fontFamily":"Geist"/)).toBeInTheDocument();
  });
});
