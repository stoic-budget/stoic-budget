// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TopBanners } from './TopBanners';

const height = (): string =>
  document.documentElement.style.getPropertyValue('--seneca-banners-height');

describe('TopBanners', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('publishes the height of the strips, and takes it back when they go', () => {
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly notify: () => void) {}
        observe(): void {
          this.notify();
        }
        disconnect = disconnect;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 32.5,
    } as DOMRect);

    const { unmount } = render(
      <TopBanners>
        <div>strip</div>
      </TopBanners>,
    );
    expect(height()).toBe('32.5px');

    unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(height()).toBe('');
  });
});
