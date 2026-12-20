// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppImportFiles } from './AppImportFiles';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    chooseFiles: 'Choose files',
    dropHint: 'or drop them here',
    removeFile: { value: 'Remove file' },
    notRecognised: { value: 'not an export we can read' },
    looksLike: { value: 'looks like {{what}}, but is missing: {{columns}}' },
    kinds: { plan: { value: 'plan' }, register: { value: 'transactions' } },
  }),
}));

const file = new File(['x'], 'plan.csv', { type: 'text/csv' });
const listed = (nearest: { app: 'ynab'; kind: 'plan'; missing: string[] } | null) => [
  { fileName: 'plan.csv', app: null, kind: null, nearest, rows: 0 },
];

describe('AppImportFiles', () => {
  it('says what a near miss lacks', () => {
    render(
      <AppImportFiles
        files={[file]}
        recognised={listed({ app: 'ynab', kind: 'plan', missing: ['assigned'] })}
        onAdd={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    expect(screen.getByText('looks like YNAB · plan, but is missing: assigned')).toBeTruthy();
  });

  it('keeps the plain wording for a file that resembles nothing', () => {
    render(
      <AppImportFiles files={[file]} recognised={listed(null)} onAdd={vi.fn()} onRemove={vi.fn()} />,
    );
    expect(screen.getByText('not an export we can read')).toBeTruthy();
  });
});
