import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UnreadStatementAlert } from './UnreadStatementAlert';

const failedPdf = {
  id: 'statement-1',
  status: 'error',
  fileType: 'pdf',
  errorMessage: 'This PDF is locked with a password',
};

describe('UnreadStatementAlert', () => {
  it('tells a PDF locked with a password apart, and what it needs', () => {
    render(
      <UnreadStatementAlert statement={{ ...failedPdf, parsingDetails: { passwordRequired: true } }} />,
    );
    expect(screen.getByText('Locked with a password')).toBeTruthy();
    expect(
      screen.getByText('Nothing read · upload a copy without the password', { exact: false }),
    ).toBeTruthy();
  });

  it('says nothing for a PDF that failed for another reason', () => {
    const { container } = render(
      <UnreadStatementAlert statement={{ ...failedPdf, errorMessage: 'No parser found' }} />,
    );
    expect(container.textContent).toBe('');
  });
});
