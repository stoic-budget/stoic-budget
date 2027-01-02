// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Circle } from '@/app/components/icons';
import { ReportDialog } from './ReportDialog';
import type { ReportTemplate } from './ReportTemplateCard';

vi.mock('@/app/i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/i18n')>()),
  useLocale: () => ({ locale: 'fr' }),
}));

// The MUI X picker needs a LocalizationProvider; the form only needs its place.
vi.mock('@/app/components/CustomDatePicker', () => ({
  default: ({ value }: { value: string }) => <span data-testid="date">{value}</span>,
}));

const toastError = vi.hoisted(() => vi.fn());
vi.mock('react-hot-toast', () => ({ default: { error: toastError } }));

const useReportPreview = vi.hoisted(() => vi.fn());
vi.mock('../hooks/useReportPreview', () => ({ useReportPreview }));

const template = (patch: Partial<ReportTemplate> = {}): ReportTemplate => ({
  id: 'pnl',
  name: 'Report',
  description: 'Description',
  icon: Circle,
  category: 'financial',
  formats: ['pdf', 'excel'],
  scopeFilters: false,
  ...patch,
});

const open = (patch: Partial<ReportTemplate> = {}) => {
  const onGenerate = vi.fn(async () => undefined);
  const onClose = vi.fn();
  render(<ReportDialog template={template(patch)} onClose={onClose} onGenerate={onGenerate} />);
  return { onGenerate, onClose };
};

const generate = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Generate & Download' }));

describe('ReportDialog', () => {
  beforeEach(() => {
    useReportPreview.mockReturnValue({ preview: null, loading: false, error: null });
  });

  it('is a dialog named after the template, with the period and the preview', () => {
    const { onClose } = open();

    expect(screen.getByRole('dialog', { name: 'Report' })).toBeInTheDocument();
    for (const name of ['Date from', 'Date to']) {
      expect(screen.getByRole('group', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('region', { name: 'Preview' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('previews exactly what it generates, in the reader’s language', () => {
    const { onGenerate } = open();

    fireEvent.click(screen.getByRole('tab', { name: 'PDF' }));
    generate();

    const sent = expect.objectContaining({ templateId: 'pnl', format: 'pdf', locale: 'fr' });
    expect(onGenerate).toHaveBeenCalledWith(sent);
    expect(useReportPreview).toHaveBeenLastCalledWith(sent);
  });

  it('marks the clicked period until a date is changed', () => {
    open();
    const chip = screen.getByRole('button', { name: 'Last year' });

    fireEvent.click(chip);

    expect(chip).toHaveAttribute('aria-pressed', 'true');
    const year = new Date().getFullYear() - 1;
    expect(screen.getAllByTestId('date').map(node => node.textContent)).toEqual([
      `${year}-01-01`,
      `${year}-12-31`,
    ]);
  });

  it('says why a file was refused and stays open', async () => {
    const onGenerate = vi.fn(async () => {
      throw new Error('A PDF page fits 12 months');
    });
    render(<ReportDialog template={template()} onClose={vi.fn()} onGenerate={onGenerate} />);

    generate();

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('A PDF page fits 12 months'));
    expect(screen.getByRole('dialog', { name: 'Report' })).toBeInTheDocument();
  });

  it('starts a month back on the last day of a long month, not in the same month', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 31 March: a month back is 28 February; setMonth rolls "31 February" on to 3 March.
    vi.setSystemTime(new Date(2027, 2, 31, 12, 0, 0));
    try {
      const { onGenerate } = open();
      generate();
      expect(onGenerate).toHaveBeenCalledWith(
        expect.objectContaining({ dateFrom: '2027-02-28', dateTo: '2027-03-31' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides the period for a snapshot and asks for no preview without one', () => {
    open({ period: 'none', preview: false, hint: 'A snapshot of today' });

    expect(screen.queryByTestId('date')).not.toBeInTheDocument();
    expect(screen.getByText('A snapshot of today')).toBeInTheDocument();
    expect(useReportPreview).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole('region', { name: 'Preview' })).not.toBeInTheDocument();
  });
});

describe('PERIOD_PRESETS', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // A mid-quarter day, deliberately late in a 31-day month.
    vi.setSystemTime(new Date(2026, 4, 20, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('computes each range against the current date', async () => {
    const { PERIOD_PRESETS, presetRangeValues } = await import('./report-period-presets');

    const ranges = Object.fromEntries(
      PERIOD_PRESETS.map(preset => [preset.labelKey, presetRangeValues(preset)]),
    );

    expect(ranges.presetThisMonth).toEqual(['2026-05-01', '2026-05-20']);
    // April has 30 days: the end date must be the real last day, not the 31st.
    expect(ranges.presetLastMonth).toEqual(['2026-04-01', '2026-04-30']);
    expect(ranges.presetThisQuarter).toEqual(['2026-04-01', '2026-05-20']);
    expect(ranges.presetYearToDate).toEqual(['2026-01-01', '2026-05-20']);
    // A rolling window counts today as its last day.
    expect(ranges.presetLast7Days).toEqual(['2026-05-14', '2026-05-20']);
    expect(ranges.presetLast30Days).toEqual(['2026-04-21', '2026-05-20']);
    expect(ranges.presetLast90Days).toEqual(['2026-02-20', '2026-05-20']);
    expect(ranges.presetLast12Months).toEqual(['2025-06-01', '2026-05-20']);
    expect(ranges.presetLastYear).toEqual(['2025-01-01', '2025-12-31']);
  });

  it('keeps the cash-flow tabs to the four calendar periods', async () => {
    const { QUICK_PERIOD_PRESETS } = await import('./report-period-presets');

    expect(QUICK_PERIOD_PRESETS.map(preset => preset.labelKey)).toEqual([
      'presetThisMonth',
      'presetLastMonth',
      'presetThisQuarter',
      'presetYearToDate',
    ]);
  });
});
