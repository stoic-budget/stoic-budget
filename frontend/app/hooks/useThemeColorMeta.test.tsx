import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { THEME_COLOR } from '@/app/lib/theme-color';
import { useThemeColorMeta } from './useThemeColorMeta';

// What the server renders: one tag per system scheme.
function addServerTags(): HTMLMetaElement[] {
  return (['light', 'dark'] as const).map(scheme => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.media = `(prefers-color-scheme: ${scheme})`;
    meta.content = THEME_COLOR[scheme];
    document.head.appendChild(meta);
    return meta;
  });
}

describe('useThemeColorMeta', () => {
  let tags: HTMLMetaElement[];
  beforeEach(() => {
    tags = addServerTags();
  });
  afterEach(() => {
    for (const tag of tags) tag.remove();
  });

  it('paints both tags in the app theme, whatever the system scheme', () => {
    // Light: the second tag starts dark, so it must be repainted to pass.
    renderHook(() => useThemeColorMeta('light', true));
    expect(tags.map(tag => tag.content)).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
  });

  it('follows a switch of the app theme', () => {
    const { rerender } = renderHook(({ theme }) => useThemeColorMeta(theme, true), {
      initialProps: { theme: 'light' as 'dark' | 'light' },
    });
    rerender({ theme: 'dark' });
    expect(tags.map(tag => tag.content)).toEqual([THEME_COLOR.dark, THEME_COLOR.dark]);
  });

  it('leaves the server tags alone until the theme is known', () => {
    renderHook(() => useThemeColorMeta('dark', false));
    expect(tags.map(tag => tag.content)).toEqual([THEME_COLOR.light, THEME_COLOR.dark]);
  });
});
