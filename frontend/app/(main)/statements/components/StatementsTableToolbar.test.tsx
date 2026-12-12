// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STATEMENT_FILTERS } from './filters/statement-filters';
import { StatementsTableToolbar } from './StatementsTableToolbar';

afterEach(cleanup);

const onFromDropdownChange = vi.fn();

function renderToolbar(props: Partial<ComponentProps<typeof StatementsTableToolbar>> = {}) {
  render(
    <StatementsTableToolbar
      loading={false}
      draftFilters={DEFAULT_STATEMENT_FILTERS}
      fromOptions={[]}
      fromDropdownOpen={false}
      duplicateStatementIds={[]}
      labels={{
        from: 'From',
        columns: 'Columns',
        apply: 'Apply',
        reset: 'Reset',
        selectDuplicates: 'Select duplicates',
      }}
      onFromDropdownChange={onFromDropdownChange}
      onUpdateFilters={vi.fn()}
      onApplyFrom={vi.fn()}
      onResetFrom={vi.fn()}
      onSelectDetectedDuplicates={vi.fn()}
      onColumnsOpen={vi.fn()}
      {...props}
    />,
  );
}

const fromButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^From/ });

describe('StatementsTableToolbar: From filter', () => {
  it('is disabled and does not open with nothing to pick', () => {
    onFromDropdownChange.mockClear();
    renderToolbar();

    fromButton().click();

    expect(fromButton().disabled).toBe(true);
    expect(fromButton().style.cursor).toBe('default');
    expect(onFromDropdownChange).not.toHaveBeenCalled();
  });

  it('opens when there is a sender to pick', () => {
    onFromDropdownChange.mockClear();
    renderToolbar({ fromOptions: [{ id: 'member-1', label: 'Member One' }] });

    fromButton().click();

    expect(onFromDropdownChange).toHaveBeenCalledWith(true);
  });

  it('stays usable while a sender is selected but no rows are left', () => {
    renderToolbar({ draftFilters: { ...DEFAULT_STATEMENT_FILTERS, from: ['member-1'] } });

    expect(fromButton().disabled).toBe(false);
  });
});
