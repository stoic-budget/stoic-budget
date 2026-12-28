// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDirtySince } from './useDirtySince';

const BUDGET = { name: 'Groceries', limitAmount: 400 };

describe('useDirtySince', () => {
  it('counts only what changed after the form opened', () => {
    const { result, rerender } = renderHook(
      ({ open, value }) => useDirtySince(open, value),
      { initialProps: { open: true, value: BUDGET } },
    );
    expect(result.current).toBe(false);

    rerender({ open: true, value: { ...BUDGET, name: 'Food' } });
    expect(result.current).toBe(true);

    // Typed back to what it was: nothing to lose.
    rerender({ open: true, value: { ...BUDGET } });
    expect(result.current).toBe(false);
  });

  it('forgets on close, so a form reset on close is not an edit, and the next opening starts clean', () => {
    const { result, rerender } = renderHook(
      ({ open, value }) => useDirtySince(open, value),
      { initialProps: { open: true, value: { ...BUDGET, name: 'Food' } } },
    );
    rerender({ open: false, value: { name: '', limitAmount: 0 } });
    expect(result.current).toBe(false);

    rerender({ open: true, value: BUDGET });
    expect(result.current).toBe(false);
  });
});
