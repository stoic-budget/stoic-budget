// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Input } from './input';

describe('Input', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows a disabled field as disabled, its figure still in ink', () => {
    act(() => root.render(<Input disabled readOnly value="1,250.00" aria-label="Total" />));

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Total"]');
    const field = input?.closest('.MuiInputBase-root');
    expect(input?.disabled).toBe(true);
    expect(field?.classList.contains('Mui-disabled')).toBe(true);
    // Figures stay ink (design tokens); only the soft fill marks the field as locked.
    const css = [...document.querySelectorAll('style')]
      .map(style => style.textContent)
      .join('')
      .replace(/\s/g, '');
    expect(css).toContain('-webkit-text-fill-color:var(--foreground)');
    expect(css).toContain('background-color:var(--surface-soft)');
    expect(css).not.toContain('-webkit-text-fill-color:var(--text-muted)');
  });
});
