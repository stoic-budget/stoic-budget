import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { tokenColor } from '@/app/test/theme-tokens';
import { TimeZoneDrawer } from './TimeZoneDrawer';

vi.mock('@/app/i18n', () => ({ useIntlayer: () => ({ noResults: { value: 'No results' } }) }));
vi.mock('@/app/components/ui/drawer-shell', () => ({
  DrawerShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe('TimeZoneDrawer', () => {
  it('marks the selected zone with theme tokens that read in both themes', () => {
    render(
      <TimeZoneDrawer
        isOpen
        onClose={() => {}}
        search=""
        onSearchChange={() => {}}
        options={[{ value: 'UTC', label: 'UTC (GMT+00:00)' }]}
        selectedValue="UTC"
        onSelect={() => {}}
        labels={{ title: 'Time zone', placeholder: 'Time zone', help: 'Help' }}
      />,
    );

    // MUI's `primary.light` fill under `primary.main` text was unreadable in the dark theme.
    const selected = screen.getByRole('button', { name: /UTC/ });
    expect(selected).toHaveStyle({
      backgroundColor: tokenColor('--primary-50'),
      color: tokenColor('--foreground'),
    });
    expect(selected).toHaveAttribute('aria-pressed', 'true');
  });
});
