'use client';

import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import type React from 'react';
import { Fragment, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryIconBadge } from '@/app/components/dashboard/CategoryIconBadge';
import { ChevronDown, ChevronRight } from '@/app/components/icons';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { Select } from '@/app/components/ui/select';
import { SnapshotSkeleton } from '@/app/components/ui/snapshot-skeleton/SnapshotSkeleton';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { blobOf } from '@/app/lib/blob-of';
import type { CategoryItem } from '@/app/lib/contracts';
import { minorUnitsOf } from '@/app/lib/currency';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { useCategoryName } from '@/app/lib/use-category-name';
import { tokens } from '@/lib/theme-tokens';
import { DatevExportCard } from './DatevExportCard';
import { ReserveFigures } from './ReserveFigures';
import { TaxCategoryGroups } from './TaxCategoryGroups';
import { TaxThresholdCard } from './TaxThresholdCard';
import { saveBlob } from './tax-return.helpers';

type Category = CategoryItem;

const YEARS_BACK = 6;
/** The documents count gives way first on a phone, so the totals stay in view. */
const NARROW_HIDDEN = { display: { xs: 'none', sm: 'table-cell' } } as const;

function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(params[key] ?? ''));
}

/**
 * One money format for the whole page: "$0", "−$20.04" — the symbol first, a
 * typographic minus, cents only when there are any.
 */
export function taxMoney(value: number, currency: string, locale: string): string {
  const digits = minorUnitsOf(currency || 'USD');
  const whole = Math.round(value * 10 ** digits) % 10 ** digits === 0;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: whole ? 0 : digits,
      maximumFractionDigits: whole ? 0 : digits,
    })
      .format(value === 0 ? 0 : value)
      .replace('-', '−');
  } catch {
    return `${value.toFixed(whole ? 0 : digits)} ${currency}`;
  }
}

const SECTION_TITLE_SX = { fontSize: 15, fontWeight: 500, color: 'text.primary' } as const;
const HINT_SX = { fontSize: 14, color: 'var(--text-muted)', maxWidth: 680 } as const;

/**
 * Everything a person needs at tax time, whatever kind of workspace it is:
 * what to hold back, which spending matters for the return, and one archive
 * with the rows and every receipt behind them.
 */
export function TaxYearView(): React.ReactElement {
  const t = useIntlayer('taxYearView');
  const { locale } = useLocale();
  const categoryName = useCategoryName();
  const money = (value: number, code: string) => taxMoney(value, code, locale);
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [downloading, setDownloading] = useState<'relevant' | 'all' | null>(null);

  const report = useQuery({
    queryKey: queryKeys.taxYearReport({ workspaceId, year }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: `/tax/year-report?year=${year}`, signal, contract: 'TaxYearReport' }),
    enabled: Boolean(workspaceId),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === workspaceId ? previous : undefined,
  });
  const reserve = useQuery({
    queryKey: queryKeys.taxReserve(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/tax/settings/reserve/amount', signal, contract: 'TaxReserve' }),
    enabled: Boolean(workspaceId),
  });
  const categories = useQuery({
    queryKey: queryKeys.categories(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories', signal, contract: 'CategoryList' }),
    enabled: Boolean(workspaceId),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['tax-year', workspaceId] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.categories(workspaceId) });
  };

  const toggleCategory = useMutation({
    mutationFn: async (category: Category) => {
      await apiClient.put(`/categories/${category.id}`, {
        taxRelevant: !category.taxRelevant,
      } satisfies ContractInput<'UpdateCategoryBody'>);
    },
    onSuccess: refresh,
    onError: error => toast.error(getApiErrorMessage(error, t.saveError.value)),
  });

  const markRow = useMutation({
    mutationFn: async ({ id, taxRelevant }: { id: string; taxRelevant: boolean | null }) => {
      await apiClient.put(`/transactions/${id}`, {
        taxRelevant,
      } satisfies ContractInput<'UpdateTransactionBody'>);
    },
    onSuccess: refresh,
    onError: error => toast.error(getApiErrorMessage(error, t.saveError.value)),
  });

  const download = async (scope: 'relevant' | 'all') => {
    setDownloading(scope);
    await apiClient
      .get(`/tax/pack?from=${year}-01-01&to=${year}-12-31&scope=${scope}`, {
        responseType: 'blob',
      })
      .then(response =>
        saveBlob(blobOf(response), `tax-pack_${year}${scope === 'all' ? '_all' : ''}.zip`),
      )
      .catch(error => toast.error(getApiErrorMessage(error, t.downloadError.value)))
      .finally(() => setDownloading(null));
  };

  const rootCategories = (categories.data ?? [])
    .filter(category => !category.parentId && category.isEnabled !== false)
    .sort((a, b) => a.name.localeCompare(b.name));
  const selectedCount = rootCategories.filter(category => category.taxRelevant).length;
  const data = report.data;
  const hasRows = Boolean(data && data.rows.length > 0);
  const currency = data?.currency ?? reserve.data?.currency ?? '';
  const reserveData = reserve.data;
  const reserveConfigured = Boolean(reserveData && (reserveData.vat || reserveData.incomeTax));

  return (
    <Stack spacing={3}>
      {/* The year, and what the page is for on its own line under it. */}
      <Stack spacing={1}>
        <Select
          size="small"
          value={String(year)}
          aria-label={t.yearLabel.value}
          onChange={value => setYear(Number(value))}
          options={Array.from({ length: YEARS_BACK }, (_, index) => {
            const value = thisYear - index;
            return { value: String(value), label: String(value) };
          })}
          sx={{ minWidth: 120, alignSelf: 'flex-start' }}
        />
        <Typography sx={HINT_SX}>{t.intro.value}</Typography>
      </Stack>

      <TaxThresholdCard />

      {/* What to hold back */}
      <Box
        sx={{
          borderRadius: tokens.radius.lg,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          p: { xs: 2, sm: 3 },
        }}
      >
        <Typography sx={{ ...SECTION_TITLE_SX, mb: 2 }}>
          {fill(t.reserveTitle.value, { year: thisYear })}
        </Typography>
        {reserve.isPending ? (
          <SnapshotSkeleton id="reports-tax-reserve" loading fallback="lines" />
        ) : reserveData && reserveConfigured ? (
          <ReserveFigures reserve={reserveData} money={money} />
        ) : (
          <Typography sx={HINT_SX}>
            {t.reserveNotSet.value}{' '}
            <Link href="/workspaces/overview?section=taxes" style={{ color: 'var(--primary)' }}>
              {t.reserveSetUp.value}
            </Link>
          </Typography>
        )}
        {reserveData && reserveConfigured ? (
          <Typography sx={{ ...HINT_SX, mt: 2 }}>{t.reserveExplain.value}</Typography>
        ) : null}
        {reserveData && reserveData.missingRateCurrencies.length > 0 ? (
          <Alert severity="warning" sx={{ mt: 1.5 }}>
            {fill(t.missingRates.value, {
              currencies: reserveData.missingRateCurrencies.join(', '),
            })}
          </Alert>
        ) : null}
      </Box>

      {/* Which categories matter: a plain yes/no list, grouped, with a count by the title. */}
      <Box>
        <Stack direction="row" sx={{ alignItems: 'baseline', gap: 1.5, flexWrap: 'wrap' }}>
          <Typography sx={SECTION_TITLE_SX}>{t.categoriesTitle.value}</Typography>
          <Typography sx={{ fontSize: 14, color: 'var(--text-muted)' }}>
            {fill(t.selectedCount.value, { count: selectedCount })}
          </Typography>
        </Stack>
        <Typography sx={{ ...HINT_SX, mt: 0.5, mb: 2 }}>{t.categoriesHint.value}</Typography>
        <TaxCategoryGroups
          categories={categories.isPending ? null : rootCategories}
          disabled={toggleCategory.isPending}
          onToggle={category => toggleCategory.mutate(category)}
        />
      </Box>

      {/* The year's tax-relevant spending and income */}
      <SnapshotSkeleton id="tax-year" loading={report.isPending} fallback="list" capture={hasRows}>
        {report.isError ? (
          <Alert severity="error">{t.loadError.value}</Alert>
        ) : data && data.rows.length > 0 ? (
          <Box sx={{ overflowX: 'auto', opacity: report.isFetching ? 0.6 : 1 }}>
            <Table size="small" aria-label={t.tableLabel.value}>
              <TableHead>
                <TableRow>
                  <TableCell>{t.colCategory.value}</TableCell>
                  <TableCell align="right">{t.colTransactions.value}</TableCell>
                  <TableCell align="right" sx={NARROW_HIDDEN}>
                    {t.colDocuments.value}
                  </TableCell>
                  <TableCell align="right">{fill(t.colTotal.value, { currency })}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.categories.map(category => {
                  const key = `${category.categoryId ?? 'none'}:${category.type}`;
                  const expanded = open.has(key);
                  const rows = data.rows.filter(
                    row => row.categoryId === category.categoryId && row.type === category.type,
                  );
                  const visual = categories.data?.find(entry => entry.id === category.categoryId);
                  return (
                    <Fragment key={key}>
                      <TableRow hover>
                        <TableCell>
                          <Button
                            size="small"
                            onClick={() =>
                              setOpen(previous => {
                                const next = new Set(previous);
                                if (next.has(key)) next.delete(key);
                                else next.add(key);
                                return next;
                              })
                            }
                            aria-expanded={expanded}
                            startIcon={
                              <Box
                                component="span"
                                sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}
                              >
                                {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                <CategoryIconBadge
                                  name={category.name}
                                  color={visual?.color}
                                  icon={visual?.icon}
                                  size={22}
                                />
                              </Box>
                            }
                            sx={{ textTransform: 'none', color: 'text.primary', fontWeight: 600 }}
                          >
                            {categoryName(category.name)}
                          </Button>
                          {category.type === 'income' ? (
                            <Chip size="small" label={t.income.value} sx={{ ml: 1 }} />
                          ) : null}
                        </TableCell>
                        <TableCell align="right">{category.count}</TableCell>
                        <TableCell align="right" sx={NARROW_HIDDEN}>
                          {category.documentCount}
                        </TableCell>
                        <TableCell align="right" className={PRIVATE_CLASS} sx={{ fontWeight: 600 }}>
                          {money(category.total, currency)}
                        </TableCell>
                      </TableRow>
                      {expanded
                        ? rows.map(row => (
                            <TableRow key={row.id} data-testid="tax-year-row">
                              <TableCell sx={{ pl: 5 }}>
                                <Typography sx={{ fontSize: 13 }}>
                                  {row.date} · {row.counterparty}
                                </Typography>
                              </TableCell>
                              <TableCell align="right">
                                <IconButton
                                  size="small"
                                  aria-label={t.excludeRow.value}
                                  title={t.excludeRow.value}
                                  disabled={markRow.isPending}
                                  onClick={() =>
                                    markRow.mutate({
                                      id: row.id,
                                      // A row marked by hand goes back to its
                                      // category; an inherited one is opted out.
                                      taxRelevant: row.markedOnRow ? null : false,
                                    })
                                  }
                                >
                                  ×
                                </IconButton>
                              </TableCell>
                              <TableCell align="right" sx={NARROW_HIDDEN}>
                                {row.documentCount}
                              </TableCell>
                              <TableCell align="right" className={PRIVATE_CLASS}>
                                {row.converted === null
                                  ? money(row.amount, row.currency)
                                  : money(row.converted, currency)}
                              </TableCell>
                            </TableRow>
                          ))
                        : null}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
            {data.missingRateCurrencies.length > 0 ? (
              <Alert severity="warning" sx={{ mt: 1.5 }}>
                {fill(t.missingRates.value, { currencies: data.missingRateCurrencies.join(', ') })}
              </Alert>
            ) : null}
          </Box>
        ) : selectedCount > 0 ? (
          <Typography sx={HINT_SX}>{fill(t.emptySelected.value, { year })}</Typography>
        ) : null}
      </SnapshotSkeleton>

      {/* The archive */}
      <Box
        sx={{
          borderRadius: tokens.radius.lg,
          border: '1px solid',
          borderColor: 'divider',
          p: { xs: 2, sm: 3 },
        }}
      >
        <Typography sx={SECTION_TITLE_SX}>{fill(t.packTitle.value, { year })}</Typography>
        <Typography sx={{ ...HINT_SX, mt: 0.5 }}>{t.packDescription.value}</Typography>
        {/* The trust line sits before the action it is about. */}
        <Typography sx={{ ...HINT_SX, mt: 1, mb: 2 }}>{t.packNote.value}</Typography>
        {/* One main action; the full archive is a quieter text link beside it. */}
        <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
          <Button
            variant="contained"
            disabled={downloading !== null}
            onClick={() => void download('relevant')}
            sx={{ textTransform: 'none', fontWeight: 500 }}
          >
            {downloading === 'relevant' ? t.preparing.value : t.downloadRelevant.value}
          </Button>
          <Button
            variant="text"
            disabled={downloading !== null}
            onClick={() => void download('all')}
            sx={{ textTransform: 'none', fontWeight: 500, px: 0.5 }}
          >
            {downloading === 'all' ? t.preparing.value : t.downloadAll.value}
          </Button>
        </Stack>
      </Box>

      <DatevExportCard year={year} />
    </Stack>
  );
}
