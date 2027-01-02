'use client';

import type React from 'react';
import { useId, useState } from 'react';
import toast from 'react-hot-toast';
import CustomDatePicker from '@/app/components/CustomDatePicker';
import { FilterChipButton } from '@/app/components/ui/filter-chip-button';
import { SplitFormDialog } from '@/app/components/ui/split-form-dialog';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer, useLocale } from '@/app/i18n';
import { getBlobApiErrorMessage, getTranslatedApiError } from '@/app/lib/api-error';
import { addMonthsClamped } from '@/app/lib/contracts/money/day';
import { localToday } from '@/app/lib/local-today';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import { useReportPreview } from '../hooks/useReportPreview';
import { ReportPreview } from './ReportPreview';
import { type ReportScope, ReportScopeFilters } from './ReportScopeFilters';
import type { ReportTemplate } from './ReportTemplateCard';
import { PERIOD_PRESETS, type PeriodPreset, presetRangeValues } from './report-period-presets';

export interface ReportGenerateParams {
  templateId: string;
  dateFrom: string;
  dateTo: string;
  format: 'pdf' | 'excel' | 'csv';
  /** Cash Flow only. */
  groupBy?: CashFlowGroupBy;
  walletIds?: string[];
  categoryIds?: string[];
  /** Language of the produced document; the reader's, not the server's. */
  locale?: ContractInput<'GenerateReportBody'>['locale'];
}

type CashFlowGroupBy = 'day' | 'week' | 'month';

interface ReportDialogProps {
  template: ReportTemplate;
  onClose: () => void;
  onGenerate: (params: ReportGenerateParams) => Promise<void>;
}

const GROUP_BY_OPTIONS: Array<{ value: CashFlowGroupBy; labelKey: string; fallback: string }> = [
  { value: 'day', labelKey: 'groupByDay', fallback: 'Day' },
  { value: 'week', labelKey: 'groupByWeek', fallback: 'Week' },
  { value: 'month', labelKey: 'groupByMonth', fallback: 'Month' },
];

/** The filters of one report on the left, what it will hold on the right. */
export function ReportDialog({
  template,
  onClose,
  onGenerate,
}: ReportDialogProps): React.JSX.Element {
  const t = useIntlayer('reportsPage');
  const { locale } = useLocale();
  const labels = t.labels as Record<string, { value?: string } | undefined>;
  const text = (key: string, fallback: string): string => labels[key]?.value ?? fallback;

  // A month back, held to that month's last day: on 31 March, 28 February, not 3 March.
  const [dateFrom, setDateFrom] = useState<string>(() => addMonthsClamped(localToday(), -1));
  const [dateTo, setDateTo] = useState<string>(() => localToday());
  // The clicked preset, not the one the dates match: early in a year several cover the same days.
  const [preset, setPreset] = useState<string | null>(null);
  const [format, setFormat] = useState<'pdf' | 'excel' | 'csv'>(
    template.formats.includes('excel') ? 'excel' : (template.formats[0] ?? 'pdf'),
  );
  const [groupBy, setGroupBy] = useState<CashFlowGroupBy>('day');
  const [generating, setGenerating] = useState(false);
  const [scope, setScope] = useState<ReportScope>({ walletIds: [], categoryIds: [] });

  const dateFromId = useId();
  const dateToId = useId();

  const showGroupBy = template.groupBy === true;
  const showScopeFilters = template.scopeFilters !== false;
  const canPreview = template.preview !== false;
  const showPeriod = template.period !== 'none';

  const applyPreset = (next: PeriodPreset): void => {
    const [from, to] = presetRangeValues(next);
    setDateFrom(from);
    setDateTo(to);
    setPreset(next.labelKey);
  };

  /** Single source of truth, so the preview can never describe a different file. */
  const params: ReportGenerateParams = {
    templateId: template.id,
    dateFrom,
    dateTo,
    format,
    // The app's locales and the server's REPORT_LOCALES are the same list.
    locale: locale as ReportGenerateParams['locale'],
    ...(showGroupBy ? { groupBy } : {}),
    ...(scope.walletIds.length ? { walletIds: scope.walletIds } : {}),
    ...(scope.categoryIds.length ? { categoryIds: scope.categoryIds } : {}),
  };
  const preview = useReportPreview(canPreview ? params : null);

  const handleGenerate = async (): Promise<void> => {
    if (generating) return;
    setGenerating(true);
    await onGenerate(params)
      // The file comes as a blob, and so does the reason it was refused.
      .catch(async error => {
        toast.error(await getBlobApiErrorMessage(error));
      })
      .finally(() => setGenerating(false));
  };

  return (
    <SplitFormDialog
      open
      onClose={onClose}
      onSubmit={() => void handleGenerate()}
      title={template.name}
      cancelText={text('cancel', 'Cancel')}
      confirmText={
        generating
          ? text('generating', 'Generating…')
          : text('generateAndDownload', 'Generate & Download')
      }
      confirmLoading={generating}
      aside={
        canPreview ? (
          <section className="seneca-ct__preview-pane" aria-label={text('preview', 'Preview')}>
            <p className="seneca-ct__preview-source">{text('preview', 'Preview')}</p>
            <ReportPreview
              data={preview.preview}
              loading={preview.loading}
              error={
                preview.error
                  ? getTranslatedApiError(
                      preview.error,
                      text('previewFailed', 'Could not build the preview'),
                    )
                  : null
              }
            />
          </section>
        ) : null
      }
    >
      <div className="seneca-ct__form" data-tour-id="reports-generator">
        <div className="seneca-ct__field seneca-ct__field--wide">
          <p className="seneca-ct__start-hint">{template.description}</p>
          {template.hint ? <p className="seneca-ct__start-hint">{template.hint}</p> : null}
        </div>

        {showPeriod && (
          <>
            <div className="seneca-ct__field" role="group" aria-labelledby={dateFromId}>
              <span id={dateFromId} className="seneca-ct__label">
                {text('dateFrom', 'Date from')}
              </span>
              <CustomDatePicker
                value={dateFrom}
                onChange={next => {
                  setDateFrom(next);
                  setPreset(null);
                }}
              />
            </div>
            <div className="seneca-ct__field" role="group" aria-labelledby={dateToId}>
              <span id={dateToId} className="seneca-ct__label">
                {text('dateTo', 'Date to')}
              </span>
              <CustomDatePicker
                value={dateTo}
                onChange={next => {
                  setDateTo(next);
                  setPreset(null);
                }}
              />
            </div>
            <div className="seneca-ct__chips seneca-ct__field--wide" data-tour-id="reports-presets">
              {PERIOD_PRESETS.map(item => (
                <FilterChipButton
                  key={item.labelKey}
                  active={preset === item.labelKey}
                  aria-pressed={preset === item.labelKey}
                  onClick={() => applyPreset(item)}
                >
                  {text(item.labelKey, item.fallback)}
                </FilterChipButton>
              ))}
            </div>
          </>
        )}

        {showScopeFilters && <ReportScopeFilters value={scope} onChange={setScope} />}

        <div className="seneca-ct__field" data-tour-id="reports-format">
          <span className="seneca-ct__label">{text('format', 'Format')}</span>
          <TextTabs
            value={format}
            onChange={setFormat}
            ariaLabel={text('format', 'Format')}
            options={template.formats.map(value => ({ value, label: value.toUpperCase() }))}
          />
        </div>

        {showGroupBy && (
          <div className="seneca-ct__field" data-tour-id="reports-group-by">
            <span className="seneca-ct__label">{text('groupBy', 'Group by')}</span>
            <TextTabs
              value={groupBy}
              onChange={setGroupBy}
              ariaLabel={text('groupBy', 'Group by')}
              options={GROUP_BY_OPTIONS.map(option => ({
                value: option.value,
                label: text(option.labelKey, option.fallback),
              }))}
            />
          </div>
        )}
      </div>
    </SplitFormDialog>
  );
}
