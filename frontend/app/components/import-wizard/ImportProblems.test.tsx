// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ImportProblems } from './ImportProblems';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return {
    useIntlayer: () =>
      autoDictionary({
        issuesTitle: value('Rows not imported'),
        rowLabel: value('Row {{row}}'),
        reasons: {
          unknown_currency: value('“{{word}}” is not a currency the app knows'),
          two_currencies: value('two currencies in one amount: “{{word}}”'),
          invalid: value('missing or invalid: {{field}}'),
        },
      }),
  };
});

describe('ImportProblems', () => {
  it('names the word an amount carried that is no known currency (#1732)', () => {
    render(
      <ImportProblems
        source={{
          batchId: null,
          target: 'transactions',
          dryRun: true,
          counts: { created: 0, updated: 0, skipped: 0, errors: 1 },
          rows: [{ index: 1, status: 'error', reason: 'unknown_currency', detail: 'din' }],
          createdIds: [],
        }}
        fieldLabel={key => key}
      />,
    );
    expect(screen.getByText('“din” is not a currency the app knows')).toBeTruthy();
  });

  it('names both currencies an amount claimed', () => {
    render(
      <ImportProblems
        source={{
          batchId: null,
          target: 'transactions',
          dryRun: true,
          counts: { created: 0, updated: 0, skipped: 0, errors: 1 },
          rows: [{ index: 2, status: 'error', reason: 'two_currencies', detail: 'US$ / CAD' }],
          createdIds: [],
        }}
        fieldLabel={key => key}
      />,
    );
    expect(screen.getByText('two currencies in one amount: “US$ / CAD”')).toBeTruthy();
  });
});
