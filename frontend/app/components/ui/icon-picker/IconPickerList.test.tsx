// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { IconPicker } from './IconPicker';

// The real virtualizer, unlike IconPicker.test.tsx: the list must hand it its scroll box.

const ICONS = vi.hoisted(() =>
  Array.from({ length: 100 }, (_, index) => `icon-${String(index).padStart(3, '0')}`),
);

vi.mock('@/app/lib/icon-catalog-api', () => ({
  fetchIconNodes: () =>
    Promise.resolve(Object.fromEntries(ICONS.map(name => [name, [['path', { d: 'M1 1h1' }]]]))),
  fetchIconWords: () => Promise.resolve({}),
}));

vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return {
    useLocale: () => ({ locale: 'en' }),
    useIntlayer: () => autoDictionary({}),
  };
});

/** jsdom has no scrolling of its own: move the box and tell its listeners. */
function scrollBox(box: Element, top: number) {
  box.scrollTop = top;
  fireEvent.scroll(box);
}

describe('IconPicker list', () => {
  // jsdom lays nothing out; without a height the virtualizer shows no rows at all.
  beforeAll(() => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(320);
    Element.prototype.scrollTo = function (this: Element, options?: ScrollToOptions | number) {
      scrollBox(this, typeof options === 'object' ? (options.top ?? 0) : 0);
    } as Element['scrollTo'];
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('is not blank when it is opened again after scrolling', async () => {
    render(<IconPicker value={null} onChange={vi.fn()} />);
    const field = screen.getByRole('combobox');
    const [first] = ICONS;
    const firstName = new RegExp(first.replace('-', ' '), 'i');

    fireEvent.focus(field);
    expect(await screen.findByRole('option', { name: firstName })).toBeInTheDocument();
    scrollBox(screen.getByRole('listbox'), 2000);
    expect(screen.queryByRole('option', { name: firstName })).not.toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'Escape' });

    fireEvent.click(field);
    expect(await screen.findByRole('option', { name: firstName })).toBeInTheDocument();
  });

  it('shows the best match when typing after scrolling', async () => {
    render(<IconPicker value={null} onChange={vi.fn()} />);
    const field = screen.getByRole('combobox');

    fireEvent.focus(field);
    await screen.findByRole('option', { name: /icon 000/i });
    scrollBox(screen.getByRole('listbox'), 2000);
    fireEvent.change(field, { target: { value: 'icon' } });

    expect(screen.getByRole('option', { name: /icon 000/i })).toBeInTheDocument();
  });
});
