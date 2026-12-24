// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SwipeableRow } from './SwipeableRow';

function renderRow() {
  const onApprove = vi.fn();
  const onSkip = vi.fn();
  render(
    <SwipeableRow disabled={false} onApprove={onApprove} onSkip={onSkip}>
      ACME Store
    </SwipeableRow>,
  );
  return { row: screen.getByTestId('swipe-row'), onApprove, onSkip };
}

const touch = (clientX: number, clientY: number) => ({ touches: [{ clientX, clientY }] });

describe('SwipeableRow', () => {
  it('approves a sideways swipe past the threshold and skips one to the left', () => {
    const { row, onApprove, onSkip } = renderRow();

    fireEvent.touchStart(row, touch(20, 600));
    fireEvent.touchMove(row, touch(60, 604));
    fireEvent.touchMove(row, touch(130, 606));
    fireEvent.touchEnd(row);
    expect(onApprove).toHaveBeenCalledTimes(1);

    fireEvent.touchStart(row, touch(200, 600));
    fireEvent.touchMove(row, touch(150, 598));
    fireEvent.touchMove(row, touch(90, 596));
    fireEvent.touchEnd(row);
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  // #1819 review: scrolling the list with a slanted thumb approved rows.
  it('never approves a gesture that started as a scroll, however far it drifts sideways', () => {
    const { row, onApprove } = renderRow();

    fireEvent.touchStart(row, touch(20, 600));
    fireEvent.touchMove(row, touch(60, 400));
    fireEvent.touchMove(row, touch(110, 150));
    fireEvent.touchEnd(row);

    expect(onApprove).not.toHaveBeenCalled();
  });

  it('forgets a swipe the browser cancelled, so the next tap approves nothing', () => {
    const { row, onApprove } = renderRow();

    fireEvent.touchStart(row, touch(20, 600));
    fireEvent.touchMove(row, touch(120, 600));
    fireEvent.touchCancel(row);
    fireEvent.touchStart(row, touch(50, 600));
    fireEvent.touchEnd(row);

    expect(onApprove).not.toHaveBeenCalled();
  });
});
