// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DecimalMarkQuestion, openFigure } from './DecimalMarkQuestion';

const post = vi.fn();
const get = vi.fn();
vi.mock('@/app/lib/api-error', () => ({
  getApiErrorMessage: (error: { message?: string }, fallback?: string) => error?.message ?? fallback,
}));
vi.mock('@/app/lib/api', () => ({
  default: { post: (...args: unknown[]) => post(...args), get: (...args: unknown[]) => get(...args) },
}));

const asked = [{ code: 'decimal_mark', passed: false, detail: { example: '1,500' } }];

describe('DecimalMarkQuestion', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const onRead = vi.fn();

  const render = async (checks: Parameters<typeof DecimalMarkQuestion>[0]['checks']) => {
    await act(async () => {
      root.render(<DecimalMarkQuestion statementId="stmt-1" checks={checks} onRead={onRead} />);
    });
  };
  const buttons = () => Array.from(container.querySelectorAll('button'));

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    post.mockReset().mockResolvedValue({});
    get.mockReset().mockResolvedValue({ data: { status: 'needs_review' } });
    onRead.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('words both choices with the figure from the file', async () => {
    await render(asked);
    expect(container.textContent).toContain('amounts like 1,500 can be read two ways');
    expect(buttons().map(button => button.textContent)).toEqual([
      'Read 1,500 as 1.500 (decimals)',
      'Read 1,500 as 1500.000 (thousands)',
    ]);
  });

  it('words a dot figure the other way round', async () => {
    await render([{ code: 'decimal_mark', passed: false, detail: { example: '12.345' } }]);
    expect(buttons().map(button => button.textContent)).toEqual([
      'Read 12.345 as 12.345 (decimals)',
      'Read 12.345 as 12345.000 (thousands)',
    ]);
  });

  it('reads the file again with the chosen mark and tells the page', async () => {
    await render(asked);
    await act(async () => buttons()[0].click());
    expect(post).toHaveBeenCalledWith('/statements/stmt-1/reprocess', undefined, {
      params: { mode: 'replace', decimalMark: ',' },
    });
    expect(onRead).toHaveBeenCalled();

    await act(async () => buttons()[1].click());
    expect(post).toHaveBeenLastCalledWith('/statements/stmt-1/reprocess', undefined, {
      params: { mode: 'replace', decimalMark: '.' },
    });
  });

  it('says what the re-read replaces', async () => {
    await render(asked);
    expect(container.textContent).toContain('categories, tags, links to receipts and goals, and transfer pairs on them are lost');
  });

  it('shows the refusal of the server in its words, and does not refresh', async () => {
    post.mockRejectedValueOnce(new Error('Rows in a filed period cannot be removed'));
    await render(asked);
    await act(async () => buttons()[0].click());
    expect(container.textContent).toContain('Rows in a filed period cannot be removed');
    expect(onRead).not.toHaveBeenCalled();
  });

  it('words a figure without a whole part', async () => {
    await render([{ code: 'decimal_mark', passed: false, detail: { example: ',500' } }]);
    expect(buttons().map(button => button.textContent)).toEqual([
      'Read ,500 as 0.500 (decimals)',
      'Read ,500 as 500.000 (thousands)',
    ]);
  });

  it('stops polling and refreshes nothing once the page is gone', async () => {
    vi.useFakeTimers();
    try {
      get.mockResolvedValue({ data: { status: 'processing' } });
      await render(asked);
      await act(async () => buttons()[0].click());
      expect(get).toHaveBeenCalledTimes(1);
      await act(async () => root.unmount());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(get).toHaveBeenCalledTimes(1);
      expect(onRead).not.toHaveBeenCalled();
      root = createRoot(container);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks nothing when no decimal mark check failed', async () => {
    await render([{ code: 'decimal_mark', passed: true, detail: { example: '1,500' } }]);
    expect(container.textContent).toBe('');
    await render([{ code: 'amount_sides', passed: false }]);
    expect(container.textContent).toBe('');
    expect(openFigure(undefined)).toBeNull();
    expect(openFigure([{ code: 'decimal_mark', passed: false, detail: { example: 'x' } }])).toBeNull();
  });
});
