'use client';

import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { Fragment } from 'react';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';

type PreviewCell = string | number;

export interface ReportPreviewData {
  title: string;
  subtitle: string;
  sections: Array<{
    title?: string;
    columns: string[];
    rows: PreviewCell[][];
    total?: PreviewCell[];
  }>;
  /** Caveats about the figures, e.g. amounts left out for want of a rate. */
  notes?: string[];
  footer?: PreviewCell[][];
  /** Some section had more rows than the preview shows. */
  truncated: boolean;
}

interface ReportPreviewProps {
  data: ReportPreviewData | null;
  loading: boolean;
  error: string | null;
}

const cellSx = {
  padding: '6px 8px',
  fontSize: 12,
  borderBottom: '1px solid var(--border)',
  color: 'var(--foreground)',
  whiteSpace: 'nowrap' as const,
};

const headCellSx = {
  ...cellSx,
  fontWeight: 500,
  color: 'var(--muted-foreground)',
  fontSize: 12,
};

/** A number, or an amount with its currency like "12.5 EUR". */
const isFigure = (cell: PreviewCell | undefined): boolean =>
  typeof cell === 'number' || /^-?[\d.,]+ [A-Z]{3}$/.test(cell ?? '');

/** Figures are hidden in privacy mode. */
const cellNode = (cell: PreviewCell): React.ReactNode =>
  isFigure(cell) ? <PrivateAmount>{String(cell)}</PrivateAmount> : String(cell);

/**
 * Columns of figures are right-aligned; names, dates and categories read from the left.
 * The total counts too (a section may hold nothing else), and so does a dash: the
 * figure that has no exchange rate.
 */
const alignments = (section: ReportPreviewData['sections'][number]): Array<'left' | 'right'> =>
  section.columns.map((_, index) =>
    [...section.rows, section.total ?? []].some(row => isFigure(row[index]) || row[index] === '—')
      ? 'right'
      : 'left',
  );

export function ReportPreview({
  data,
  loading,
  error,
}: ReportPreviewProps): React.JSX.Element | null {
  const t = useIntlayer('reportsPage');
  const labels = t.labels as Record<string, { value?: string } | undefined>;
  const text = (key: string, fallback: string): string => labels[key]?.value ?? fallback;

  // A rebuild keeps the old figures on screen, dimmed; only the first build has nothing to show.
  if (loading && !data) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2 }}>
        <CircularProgress size={14} />
        <Typography variant="caption" sx={{ color: 'var(--muted-foreground)' }}>
          {text('previewLoading', 'Building preview…')}
        </Typography>
      </Box>
    );
  }

  if (error) {
    return (
      <Typography variant="caption" sx={{ color: 'var(--money-down)' }}>
        {error}
      </Typography>
    );
  }

  if (!data) {
    return null;
  }

  const isEmpty = data.sections.every(section => section.rows.length === 0);

  return (
    <Box
      sx={{ overflowX: 'auto', opacity: loading ? 0.55 : 1, transition: 'opacity 120ms ease' }}
      aria-busy={loading}
      data-tour-id="reports-preview"
    >
      <Typography variant="caption" sx={{ color: 'var(--muted-foreground)' }}>
        {data.subtitle}
      </Typography>

      {(data.notes ?? []).map(note => (
        <Typography
          key={note}
          variant="caption"
          sx={{ display: 'block', color: 'var(--color-warning-soft-text)' }}
        >
          {note}
        </Typography>
      ))}

      {isEmpty ? (
        <Typography variant="body2" sx={{ mt: 1, color: 'var(--muted-foreground)' }}>
          {text('previewEmpty', 'No data for this period and filter')}
        </Typography>
      ) : (
        data.sections.map(section => {
          const align = alignments(section);
          // Headings repeat (the "Net" lines have two blank ones), so a column is its position too.
          const keys = section.columns.map((column, index) => `${index}:${column}`);
          return (
            <Box key={section.title ?? section.columns.join('|')} sx={{ mt: 1.5 }}>
              {section.title && (
                <Typography
                  variant="caption"
                  sx={{
                    fontWeight: 500,
                    color: 'var(--foreground)',
                  }}
                >
                  {section.title}
                </Typography>
              )}
              <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', mt: 0.5 }}>
                <thead>
                  <tr>
                    {section.columns.map((column, index) => (
                      <Box
                        component="th"
                        key={keys[index]}
                        sx={{ ...headCellSx, textAlign: align[index] }}
                      >
                        {column}
                      </Box>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.rows.map((row, rowIndex) => (
                    // Rows are positional slices of a generated document; there is no id.
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable identity
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <Box
                          component="td"
                          key={keys[cellIndex]}
                          sx={{ ...cellSx, textAlign: align[cellIndex] }}
                        >
                          {cellNode(cell)}
                        </Box>
                      ))}
                    </tr>
                  ))}
                  {section.total && (
                    <tr>
                      {section.total.map((cell, cellIndex) => (
                        <Box
                          component="td"
                          key={keys[cellIndex]}
                          sx={{
                            ...cellSx,
                            borderTop: '1px solid var(--foreground)',
                            fontWeight: 500,
                            textAlign: align[cellIndex],
                          }}
                        >
                          {cellNode(cell)}
                        </Box>
                      ))}
                    </tr>
                  )}
                </tbody>
              </Box>
            </Box>
          );
        })
      )}

      {data.footer?.map(line => (
        <Typography
          key={String(line[0])}
          variant="body2"
          sx={{
            fontWeight: 500,
            mt: 1,
            color: 'var(--foreground)',
          }}
        >
          {line.map((cell, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed label-and-figures line
            <Fragment key={index}>
              {index > 0 ? '  ' : null}
              {cellNode(cell)}
            </Fragment>
          ))}
        </Typography>
      ))}

      {data.truncated && (
        <Typography
          variant="caption"
          sx={{ display: 'block', mt: 1, color: 'var(--muted-foreground)' }}
        >
          {text('previewTruncated', 'Preview shows the first rows; the file contains everything.')}
        </Typography>
      )}
    </Box>
  );
}
