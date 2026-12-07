import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useConfirmDelete } from './useConfirmDelete';

const NAME = "ACME $$ Cloud $& Storage";

function Row({ remove }: { remove: (id: string) => void }): React.JSX.Element {
  const { ask, dialog } = useConfirmDelete([{ id: 'row-1', name: NAME }], remove);
  return (
    <>
      <button type="button" onClick={() => ask('row-1')}>
        trash
      </button>
      {dialog}
    </>
  );
}

describe('useConfirmDelete', () => {
  it('deletes only after the question is answered', () => {
    const remove = vi.fn();
    render(<Row remove={remove} />);

    fireEvent.click(screen.getByText('trash'));
    expect(screen.getByText(`Delete “${NAME}”?`)).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledWith('row-1');
  });

  it('keeps the name while the dialog closes', () => {
    render(<Row remove={vi.fn()} />);

    fireEvent.click(screen.getByText('trash'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByText('Delete “”?')).not.toBeInTheDocument();
  });
});
