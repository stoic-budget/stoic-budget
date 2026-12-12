import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Bookmark, BookmarkOutline, Star, StarBorder, ThumbsUp, ThumbsUpFilled, X } from '.';

const paint = (container: HTMLElement) => container.querySelector('svg > g');

describe('line icons', () => {
  it('draws an outline in the current colour, at one stroke whatever the caller asks for', () => {
    const { container } = render(<X size={14} strokeWidth={3} />);

    expect(paint(container)).toHaveAttribute('fill', 'none');
    expect(paint(container)).toHaveAttribute('stroke', 'currentColor');
    expect(paint(container)).toHaveAttribute('stroke-width', '1.5');
    expect(container.querySelector('svg')).toHaveStyle({ fontSize: '14px' });
  });

  it.each([
    ['star', Star, StarBorder],
    ['bookmark', Bookmark, BookmarkOutline],
    ['thumbs up', ThumbsUpFilled, ThumbsUp],
  ])('tells the two halves of a pair apart: %s', (_name, On, Off) => {
    const on = render(<On />).container;
    const off = render(<Off />).container;

    expect(paint(on)).toHaveAttribute('fill', 'currentColor');
    expect(paint(off)).toHaveAttribute('fill', 'none');
  });

  it('is hidden from screen readers', () => {
    const { container } = render(<X />);

    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
