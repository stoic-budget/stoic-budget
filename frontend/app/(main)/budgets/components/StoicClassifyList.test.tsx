// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StoicCategory } from '../hooks/useStoicBalance';
import { StoicClassifyList } from './StoicClassifyList';

vi.mock('../hooks/useStoicClassText', () => ({
  useClassText: () => ({
    t: new Proxy({}, { get: (_, key) => ({ value: String(key) }) }),
    names: {},
  }),
}));
vi.mock('@/app/i18n', () => ({ useLocale: () => ({ locale: 'en' }) }));

const category = (name: string, spent: number | null): StoicCategory => ({
  id: name,
  name,
  parentId: null,
  stoicClass: 'work',
  source: 'user',
  helpsOthers: false,
  helpsOthersSource: 'user',
  spent,
  active: true,
  budgeted: false,
});

describe('StoicClassifyList', () => {
  it('ranks nothing by spending while one category has no figure', () => {
    render(
      <StoicClassifyList
        categories={[category('Beta', 900), category('Alpha', 10), category('Gamma', null)]}
        classifying={null}
        onJudge={() => undefined}
      />,
    );

    const shown = screen.getAllByText(/^(Alpha|Beta|Gamma)$/).map(node => node.textContent);
    expect(shown).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
});
