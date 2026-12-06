'use client';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  TextField,
  Typography,
} from '@mui/material';
import { useParams, useRouter } from 'next/navigation';
import { buildSourceColumnTitles } from '@/app/(main)/custom-tables/labels';
import CustomDatePicker from '@/app/components/CustomDatePicker';
import { CheckCircle2, ChevronDown } from '@/app/components/icons';
import { NotesPanel } from '@/app/components/notes/NotesPanel';
import { Breadcrumbs } from '@/app/components/ui/breadcrumbs';
import { DetailActionButton } from '@/app/components/ui/detail-action-button';
import { Spinner } from '@/app/components/ui/spinner';
import { useAuth } from '@/app/hooks/useAuth';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { tokens } from '@/lib/theme-tokens';
import { BalanceReviewAlert, balanceReviewLabels } from './components/BalanceReviewAlert';
import { BulkSelectionBar } from './components/BulkSelectionBar';
import { checkClosingBalance } from './components/balance-check';
import { EditStatementSkeleton } from './components/EditStatementSkeleton';
import { ParsingFacts } from './components/ParsingFacts';
import { StatementDetailsFields } from './components/StatementDetailsFields';
import { StatementNotice } from './components/StatementNotice';
import { StatementRowsSection } from './components/StatementRowsSection';
import { StatementSummaryCards } from './components/StatementSummaryCards';
import { filterEnabledCategories, numberFormatter, resolveLocale } from './editHelpers';
import { confirmButtonLabel, needsCategory, sharedCategoryId } from './helpers/payee-groups';
import { spreadMessages } from './hooks/category-target';
import { useConfirmStatement } from './hooks/useConfirmStatement';
import { useStatementEditForm } from './hooks/useStatementEditForm';
import { ParsingWarningsPanel } from './ParsingWarningsPanel';
import StatementCategoryDrawer from './StatementCategoryDrawer';

export default function EditStatementPage(): React.JSX.Element {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const t = useIntlayer('statementEditPage');
  const tablesDictionary = useIntlayer('customTablesPage');
  const labels = t.labels as Record<string, { value: string }>;
  const columns = t.columns as Record<string, { value?: string }>;
  const { locale } = useLocale();
  const statementId = params.id as string;

  const {
    statement,
    setStatement: SetStatement,
    transactions,
    setTransactions: SetTransactions,
    loading,
    saving,
    exportingToTable,
    error,
    setError,
    success,
    setSuccess,
    selectedRows,
    setSelectedRows: SetSelectedRows,
    categories,
    bulkCategoryDialogOpen,
    categoryTarget,
    metadataForm,
    setMetadataForm: SetMetadataForm,
    exportConfirmOpen,
    setExportConfirmOpen,
    parsingDetailsExpanded,
    setParsingDetailsExpanded,
    balanceStartInputRef,
    balanceEndInputRef,
    loadData: LoadData,
    handleExportToCustomTable,
    handleRowSelect,
    handleSelectAll,
    handleMetadataChange,
    handleResolveParsingWarning,
    handleConvertDroppedSample,
    handleDelete,
    handleBulkDelete,
    handleOpenBulkCategory,
    handleOpenRowCategory,
    handleOpenRowsCategory,
    handleCloseCategory,
    handleApplyCategory,
  } = useStatementEditForm({
    statementId,
    user,
    router,
    messages: {
      loadDataError: t.errors.loadData.value,
      saveTransactionError: t.errors.saveTransaction.value,
      deleteTransactionError: t.errors.deleteTransaction.value,
      deleteTransactionsError: t.errors.deleteTransactions.value,
      assignCategoryError: t.errors.assignCategory.value,
      exportLoading: t.labels.exportLoading.value,
      exportSuccess: t.labels.exportSuccess.value,
      exportFailure: t.labels.exportFailure.value,
      exportDescription: t.labels.exportDescription.value,
      statementNamePrefix: t.labels.statementNamePrefix.value,
      spread: spreadMessages(labels),
    },
    sourceColumnTitles: buildSourceColumnTitles(tablesDictionary),
  });

  const { confirming, confirmAll } = useConfirmStatement(statementId, LoadData, {
    done: labels.confirmAllDone?.value,
    uncategorized: labels.confirmAllUncategorized?.value,
    failed: labels.confirmAllFailed?.value,
  });

  const enabledStatementCategories = filterEnabledCategories(categories);
  const bulkSelectedCategoryId = sharedCategoryId(
    transactions.filter(row => (categoryTarget?.ids ?? [...selectedRows]).includes(row.id)),
  );
  if (loading) {
    return <EditStatementSkeleton />;
  }

  const hasUnconfirmedRows = transactions.some(transaction => transaction.isVerified === false);
  // The fallback "Uncategorized" counts as no category: it is what the import put there.
  const missingCategoryCount = transactions.filter(
    transaction => needsCategory(transaction) || transaction.category?.isEnabled === false,
  ).length;

  const totalIncome = transactions.reduce((sum, t) => {
    const credit = Number(t.credit);
    return sum + (Number.isNaN(credit) ? 0 : credit);
  }, 0);

  const totalExpense = transactions.reduce((sum, t) => {
    const debit = Number(t.debit);
    return sum + (Number.isNaN(debit) ? 0 : debit);
  }, 0);

  const parsingErrorCount = statement?.parsingDetails?.errors?.length || 0;
  const parsingWarningCount = statement?.parsingDetails?.warnings?.length || 0;
  const readinessSeverity: 'success' | 'warning' | 'error' =
    missingCategoryCount > 0
      ? 'error'
      : parsingErrorCount > 0 || parsingWarningCount > 0
        ? 'warning'
        : 'success';

  const readinessTitle =
    readinessSeverity === 'error'
      ? labels.alertNeedsFixTitle?.value
      : readinessSeverity === 'warning'
        ? labels.alertReviewTitle?.value
        : labels.alertReadyTitle?.value;

  const readinessDetails: string[] = [];

  if (missingCategoryCount > 0) {
    readinessDetails.push(
      labels.alertTransactionsCategoryMissing.value.replace(
        '{count}',
        String(missingCategoryCount),
      ),
    );
  }

  if (parsingErrorCount > 0) {
    readinessDetails.push(
      labels.alertParsingErrors.value.replace('{count}', String(parsingErrorCount)),
    );
  }

  if (parsingWarningCount > 0) {
    readinessDetails.push(
      labels.alertParsingWarnings.value.replace('{count}', String(parsingWarningCount)),
    );
  }

  if (!transactions.length) {
    readinessDetails.push(labels.alertNoTransactions?.value);
  }

  const readinessMessage =
    readinessDetails.length > 0 ? readinessDetails.join(' · ') : labels.alertReadyBody?.value;

  const readinessInlineText = `${readinessTitle}: ${readinessMessage}`;

  const statementCurrency =
    transactions.find(transaction => transaction.currency)?.currency ??
    statement?.parsingDetails?.metadataExtracted?.headerDisplay?.currencyDisplay ??
    null;
  // Totals, groups and balances in the statement's currency; a row, in its own.
  const formatNumber = numberFormatter(locale, statementCurrency);
  const toAmount = (value: unknown): number | null =>
    value === null || value === undefined || value === '' || Number.isNaN(Number(value))
      ? null
      : Number(value);
  const openingBalance = toAmount(statement?.balanceStart);
  const safeExpense = !Number.isNaN(totalExpense) && totalExpense >= 0 ? totalExpense : 0;
  const safeIncome = !Number.isNaN(totalIncome) && totalIncome >= 0 ? totalIncome : 0;
  const bankClosing = toAmount(statement?.balanceEnd);
  const { closing: closingBalance, matches: closingMatches } = checkClosingBalance({
    opening: openingBalance,
    expense: safeExpense,
    income: safeIncome,
    bank: bankClosing,
    currency: statementCurrency,
  });

  return (
    <Container
      maxWidth={false}
      sx={{ py: 5, height: '100%', overflowY: 'auto', overflowX: 'hidden' }}
    >
      {/* Header */}
      <Box sx={{ mb: 4 }}>
        <Box sx={{ mb: 3 }}>
          <Breadcrumbs parent="/statements" current={statement?.fileName} />
        </Box>
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 2,
            flexWrap: 'wrap',
          }}
        >
          <Box sx={{ minWidth: 240 }}>
            <Typography
              variant="h4"
              component="h1"
              sx={{
                fontWeight: 500,
                mb: 0.5,
                color: 'text.primary',
                letterSpacing: '-0.02em',
              }}
            >
              {statement?.fileName}
            </Typography>
            {/* Period, size and currency in one quiet line: no chip, no fourth card. */}
            <Typography
              data-testid="statement-transactions-chip"
              sx={{ fontSize: 14, color: 'var(--text-muted)' }}
            >
              {[
                statement?.statementDateFrom && statement?.statementDateTo
                  ? `${formatStoredDate(statement.statementDateFrom)} – ${formatStoredDate(statement.statementDateTo)}`
                  : null,
                `${statement?.totalTransactions} ${t.labels.transactionsCount.value}`,
                statementCurrency,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <DetailActionButton
              onClick={() => setExportConfirmOpen(true)}
              disabled={exportingToTable || !transactions.length}
            >
              {exportingToTable ? <Spinner size={18} /> : null}
              {t.labels.exportButton.value}
            </DetailActionButton>
            {/* The page's main action: outlined until it can be pressed, then filled. */}
            <DetailActionButton
              variant={confirming || !hasUnconfirmedRows ? 'outline' : 'default'}
              onClick={() => void confirmAll()}
              disabled={confirming || !hasUnconfirmedRows}
            >
              {confirming ? <Spinner size={18} /> : <CheckCircle2 size={18} />}
              {confirmButtonLabel(transactions, labels)}
            </DetailActionButton>
          </Box>
        </Box>
      </Box>

      {/* What is left before this statement can go in: a quiet panel with an
          ochre dot, and the fix right in it. Not an error banner: a missing
          category blocks nothing yet. */}
      {readinessSeverity !== 'success' ? (
        <Box
          role="status"
          sx={{
            mb: 3,
            px: 2,
            py: 1,
            minHeight: 42,
            display: 'flex',
            alignItems: 'center',
            gap: 1.25,
            borderRadius: 1.5,
            bgcolor: 'var(--surface-soft)',
          }}
        >
          <Box
            aria-hidden
            sx={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              bgcolor: 'var(--attention)',
              flexShrink: 0,
            }}
          />
          <Typography
            variant="body2"
            sx={{
              flex: 1,
              minWidth: 0,
              lineHeight: 1.35,
              color: 'var(--foreground)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={readinessInlineText}
          >
            <Box component="span" sx={{ fontWeight: 500 }}>
              {readinessTitle}
            </Box>
            {`: ${readinessMessage}`}
          </Typography>
        </Box>
      ) : null}

      {statement && (
        <BalanceReviewAlert
          statement={statement}
          parsingDetails={statement.parsingDetails}
          formatNumber={formatNumber}
          onConfirmed={LoadData}
          labels={balanceReviewLabels(labels)}
        />
      )}

      {statement ? (
        <StatementDetailsFields statement={statement} onAccountChanged={LoadData} />
      ) : null}

      {/* Alerts */}
      {error && (
        <StatementNotice tone="error" onClose={() => setError('')}>
          {error}
        </StatementNotice>
      )}

      {success && (
        <StatementNotice tone="success" onClose={() => setSuccess(false)}>
          {t.labels.changesSaved}
        </StatementNotice>
      )}

      <StatementSummaryCards
        opening={openingBalance}
        expense={safeExpense}
        income={safeIncome}
        closing={closingBalance}
        bankClosing={bankClosing}
        closingMatches={closingMatches}
        currency={statementCurrency}
        formatNumber={formatNumber}
        labels={labels}
      />

      {/* Editing & Parsing Details Accordion */}
      <Accordion
        expanded={
          parsingDetailsExpanded ??
          (parsingErrorCount > 0 ||
            parsingWarningCount > 0 ||
            (statement?.parsingDetails?.droppedSamples?.length ?? 0) > 0)
        }
        onChange={(_, expanded) => setParsingDetailsExpanded(expanded)}
        elevation={0}
        disableGutters
        sx={{
          mb: 4,
          bgcolor: 'transparent',
          '&:before': { display: 'none' },
          overflow: 'hidden',
        }}
      >
        {/* A text link that opens the details, not a full-width card of its own. */}
        <AccordionSummary
          expandIcon={<ChevronDown size={16} />}
          sx={{
            px: 0,
            minHeight: 0,
            justifyContent: 'flex-start',
            '& .MuiAccordionSummary-content': { flexGrow: 0, my: 0.5 },
            '& .MuiAccordionSummary-expandIconWrapper': { color: 'var(--primary)', ml: 0.5 },
          }}
        >
          <Typography sx={{ fontSize: 14, fontWeight: 500, color: 'var(--primary)' }}>
            {t.labels.parsingDetails?.value}
          </Typography>
        </AccordionSummary>
        <AccordionDetails sx={{ p: 3 }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: '1fr',
                sm: '1fr 1fr',
                md: '1fr 1fr 1fr 1fr',
              },
              gap: 3,
              mb: statement?.parsingDetails ? 3 : 0,
            }}
          >
            <CustomDatePicker
              containerTestId="statement-metadata-field-start-date"
              label={labels.startDate?.value}
              value={metadataForm.statementDateFrom}
              onChange={value => handleMetadataChange('statementDateFrom', value)}
              helperText={
                statement?.parsingDetails?.metadataExtracted?.dateFrom
                  ? `${labels.fromFilePrefix?.value}${formatStoredDate(statement.parsingDetails.metadataExtracted.dateFrom, resolveLocale(locale))}`
                  : undefined
              }
            />
            <CustomDatePicker
              containerTestId="statement-metadata-field-end-date"
              label={labels.endDate?.value}
              value={metadataForm.statementDateTo}
              onChange={value => handleMetadataChange('statementDateTo', value)}
              helperText={
                statement?.parsingDetails?.metadataExtracted?.dateTo
                  ? `${labels.fromFilePrefix?.value}${formatStoredDate(statement.parsingDetails.metadataExtracted.dateTo, resolveLocale(locale))}`
                  : undefined
              }
            />
            <div data-testid="statement-metadata-field-opening-balance">
              <TextField
                type="number"
                fullWidth
                size="small"
                label={labels.openingBalance?.value}
                inputRef={balanceStartInputRef}
                value={metadataForm.balanceStart}
                onChange={e => handleMetadataChange('balanceStart', e.target.value)}
                placeholder="0.00"
                helperText={
                  statement?.parsingDetails?.metadataExtracted?.balanceStart
                    ? `${labels.fromFilePrefix?.value}${formatNumber(statement.parsingDetails.metadataExtracted.balanceStart)}`
                    : labels.enterOpeningBalance?.value
                }
                sx={{
                  '& .MuiOutlinedInput-root': {
                    '&:hover fieldset': {
                      borderColor: 'primary.main',
                    },
                  },
                }}
              />
            </div>
            <div data-testid="statement-metadata-field-closing-balance">
              <TextField
                type="number"
                fullWidth
                size="small"
                label={labels.balanceEnd?.value}
                inputRef={balanceEndInputRef}
                value={metadataForm.balanceEnd}
                onChange={e => handleMetadataChange('balanceEnd', e.target.value)}
                placeholder="0.00"
                helperText={
                  statement?.parsingDetails?.metadataExtracted?.balanceEnd
                    ? `${labels.fromFilePrefix?.value}${formatNumber(statement.parsingDetails.metadataExtracted.balanceEnd)}`
                    : labels.enterManuallyHint?.value
                }
                sx={{
                  '& .MuiOutlinedInput-root': {
                    '&:hover fieldset': {
                      borderColor: 'primary.main',
                    },
                  },
                }}
              />
            </div>
          </Box>

          {statement?.parsingDetails && (
            <>
              <Divider sx={{ mb: 3 }} />
              <ParsingFacts details={statement.parsingDetails} labels={labels} />

              {(statement.parsingDetails.warnings?.length || 0) > 0 ||
              (statement.parsingDetails.droppedSamples?.length || 0) > 0 ? (
                <ParsingWarningsPanel
                  warnings={statement.parsingDetails.warnings || []}
                  droppedSamples={statement.parsingDetails.droppedSamples || []}
                  onConvertDroppedSample={({ sample, index, warning }) =>
                    handleConvertDroppedSample(sample, index, warning)
                  }
                  onResolveWarning={({ warning }) => handleResolveParsingWarning(warning)}
                  fixTooltipLabel={labels.fixDroppedRow?.value}
                  resolveBalanceTooltipLabel={labels.balanceEnd?.value}
                  title={labels.warnings?.value}
                />
              ) : null}
            </>
          )}
        </AccordionDetails>
      </Accordion>

      <Dialog
        open={exportConfirmOpen}
        onClose={() => setExportConfirmOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle sx={{ fontSize: 22, fontWeight: 600 }}>
          {t.labels.exportConfirmTitle.value}
        </DialogTitle>
        <DialogContent dividers>
          <p style={{ fontSize: 16, lineHeight: 2, color: 'var(--foreground)' }}>
            {t.labels.exportConfirmBody.value}
          </p>
        </DialogContent>
        <DialogActions sx={{ px: 4, py: 3, gap: 1.5, justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={() => setExportConfirmOpen(false)}
            style={{
              borderRadius: tokens.radius.md,
              border: '1px solid var(--border-color)',
              background: 'var(--card-bg)',
              padding: '10px 24px',
              fontSize: 16,
              fontWeight: 500,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            {t.labels.cancel.value}
          </button>
          <button
            type="button"
            onClick={() => {
              setExportConfirmOpen(false);
              void handleExportToCustomTable();
            }}
            disabled={exportingToTable || !transactions.length}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              borderRadius: tokens.radius.md,
              background: 'var(--primary-fill)',
              padding: '10px 24px',
              fontSize: 16,
              fontWeight: 500,
              color: '#fff',
              cursor: 'pointer',
              border: 'none',
            }}
          >
            {exportingToTable ? <Spinner style={{ height: 16, width: 16, color: '#fff' }} /> : null}
            {t.labels.exportConfirmConfirm.value}
          </button>
        </DialogActions>
      </Dialog>

      {/* Bulk Actions */}
      {selectedRows.size > 0 && (
        <BulkSelectionBar
          count={selectedRows.size}
          labels={labels}
          saving={saving}
          onAssignCategory={handleOpenBulkCategory}
          onDelete={handleBulkDelete}
        />
      )}

      <StatementRowsSection
        transactions={transactions}
        selectedRows={selectedRows}
        locale={locale}
        formatNumber={formatNumber}
        columns={columns}
        labels={labels}
        onSelectAll={handleSelectAll}
        onRowSelect={handleRowSelect}
        onCategoryClick={handleOpenRowCategory}
        onDelete={handleDelete}
        onPickRows={handleOpenRowsCategory}
        fixRows={statement?.status === 'needs_review' ? LoadData : undefined}
      />

      {statement && (
        <div
          style={{
            marginTop: 24,
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            background: 'var(--card-bg)',
            padding: 20,
          }}
        >
          <NotesPanel entityType="statement" entityId={statement.id} />
        </div>
      )}

      {/* The app's category drawer: opened from a row's category it sets that row,
          from the bulk bar every selected row. */}
      <StatementCategoryDrawer
        open={bulkCategoryDialogOpen}
        onClose={handleCloseCategory}
        categories={enabledStatementCategories}
        selectedCategoryId={bulkSelectedCategoryId}
        selecting={saving}
        onSelect={categoryId => void handleApplyCategory(categoryId)}
      />
    </Container>
  );
}
