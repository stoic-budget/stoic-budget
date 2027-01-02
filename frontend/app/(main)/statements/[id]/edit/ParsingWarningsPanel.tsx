'use client';

import { Dialog, DialogTitle } from '@mui/material';
import { useMemo } from 'react';
import { CurrencyDrawer } from '@/app/components/receipts/components/CurrencyDrawer';
import { useIntlayer } from '@/app/i18n';
import type { StatementParsingDetails } from '@/app/lib/contracts';
import { useReceiptIssueLabel } from '@/app/lib/receipt-issue-label';
import { DroppedSampleForm } from './DroppedSampleForm';
import {
  extractTxKey,
  isBalanceMismatchWarning,
  isRepairableWarning,
  toDroppedSample,
} from './helpers/warning-formatters';
import {
  type EditableWarningEntry,
  useParsingWarningsPanel,
} from './hooks/useParsingWarningsPanel';
import { WarningsList } from './WarningsList';

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

/** A parsed row the import left out, as the parser kept it. */
export type ParsingDroppedSample = Exclude<
  NonNullable<StatementParsingDetails['droppedSamples']>[number],
  string
>;

export type ParsingDroppedSampleTransaction = NonNullable<ParsingDroppedSample['transaction']>;

export type ConvertDroppedSamplePayload = {
  sample: ParsingDroppedSample;
  index: number;
  warning?: string;
};

export type ResolveWarningPayload = {
  warning: string;
  index: number;
};

interface ParsingWarningsPanelProps {
  warnings: string[];
  droppedSamples?: Array<string | ParsingDroppedSample>;
  onConvertDroppedSample?: (payload: ConvertDroppedSamplePayload) => void | Promise<void>;
  onResolveWarning?: (payload: ResolveWarningPayload) => void;
  fixTooltipLabel?: string;
  resolveBalanceTooltipLabel?: string;
  title?: string;
  helperText?: string;
}

// ---------------------------------------------------------------------------
// Re-exports for backward compatibility
// ---------------------------------------------------------------------------

// One array for every render: a fresh `[]` default re-derives the entries each
// render, and the draft sync effect then re-renders forever.
const NO_DROPPED_SAMPLES: Array<string | ParsingDroppedSample> = [];

// ---------------------------------------------------------------------------
// Editable entry builder
// ---------------------------------------------------------------------------

type FallbackCtx = {
  warnings: string[];
  sampleKeyByReason: Map<string, string>;
  sampleKeyByTxKey: Map<string, string>;
};

const buildFallbackEntries = ({
  warnings,
  sampleKeyByReason,
  sampleKeyByTxKey,
}: FallbackCtx): EditableWarningEntry[] =>
  warnings.flatMap((warning, warningIndex) => {
    const warningTxKey = extractTxKey(warning);
    const matchedKey =
      sampleKeyByReason.get(warning) ??
      (warningTxKey ? sampleKeyByTxKey.get(warningTxKey) : undefined);
    if (matchedKey || !(isRepairableWarning(warning) || isBalanceMismatchWarning(warning))) {
      return [];
    }
    const entry: EditableWarningEntry = {
      key: `warning:${warningIndex}`,
      sample: { reason: warning },
      reason: warning,
      txKey: warningTxKey,
      action: isBalanceMismatchWarning(warning) ? 'resolve' : 'convert',
    };
    return [entry];
  });

const buildEditableEntries = ({
  droppedSamples,
  warnings,
}: {
  droppedSamples: Array<string | ParsingDroppedSample>;
  warnings: string[];
}): EditableWarningEntry[] => {
  const sampleEntries: EditableWarningEntry[] = droppedSamples.map((sample, index) => {
    const normalized = toDroppedSample(sample);
    return {
      key: `sample:${index}`,
      sample: normalized,
      reason: normalized.reason,
      txKey: extractTxKey(normalized.reason),
      action: 'convert',
    };
  });

  const sampleKeyByReason = new Map(sampleEntries.map(e => [e.reason, e.key] as const));
  const sampleKeyByTxKey = new Map(
    sampleEntries
      .filter((e): e is EditableWarningEntry & { txKey: string } => Boolean(e.txKey))
      .map(e => [e.txKey, e.key] as const),
  );

  const fallbackEntries = buildFallbackEntries({ warnings, sampleKeyByReason, sampleKeyByTxKey });
  return [...sampleEntries, ...fallbackEntries];
};

// ---------------------------------------------------------------------------
// Inner sub-components
// ---------------------------------------------------------------------------

type ConvertDialogProps = {
  panel: ReturnType<typeof useParsingWarningsPanel>;
};

function ConvertDialog({ panel }: ConvertDialogProps): React.JSX.Element {
  const { isDialogOpen, selectedEntry, selectedDraft, selectedWarning } = panel;
  const t = useIntlayer('statementDroppedSampleForm');
  return (
    <Dialog
      open={isDialogOpen}
      onClose={() => panel.setSelectedWarning(null)}
      fullWidth
      maxWidth="md"
    >
      <DialogTitle>{t.dialogTitle}</DialogTitle>
      {isDialogOpen &&
      selectedEntry !== null &&
      selectedDraft !== null &&
      selectedWarning !== null ? (
        <DroppedSampleForm
          selectedWarning={selectedWarning.warning}
          entryKey={selectedEntry.key}
          draft={selectedDraft}
          canConvert={panel.selectedCanConvert}
          isConverting={panel.selectedIsConverting}
          onUpdateDraft={panel.updateDraft}
          onOpenCurrencyPicker={() => panel.setCurrencyPickerOpen(true)}
          onCancel={() => panel.setSelectedWarning(null)}
          onConvert={() => {
            void panel.handleConvert();
          }}
        />
      ) : null}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function ParsingWarningsPanel({
  warnings,
  droppedSamples = NO_DROPPED_SAMPLES,
  onConvertDroppedSample,
  onResolveWarning,
  fixTooltipLabel,
  resolveBalanceTooltipLabel,
  title,
  helperText,
}: ParsingWarningsPanelProps): React.JSX.Element | null {
  const t = useIntlayer('statementDroppedSampleForm');
  const issueLabel = useReceiptIssueLabel();
  const editableEntries = useMemo(
    () => buildEditableEntries({ droppedSamples, warnings }),
    [droppedSamples, warnings],
  );
  const panel = useParsingWarningsPanel({
    warnings,
    editableEntries,
    onConvertDroppedSample,
    onResolveWarning,
  });

  if (warnings.length === 0 && droppedSamples.length === 0) {
    return null;
  }

  return (
    <>
      {/* No frame and no icon per line: one ochre dot says "look here", the rows stay ink. */}
      <section className="seneca-parse-warnings" aria-label={title ?? t.panelTitle.value}>
        <h3 className="seneca-parse-warnings__title">{title ?? t.panelTitle}</h3>
        {helperText ? <p className="seneca-parse-warnings__helper">{helperText}</p> : null}
        <WarningsList
          // A scan's reading notes come as codes; other warnings stay as they are.
          warnings={warnings.map(issueLabel)}
          editableEntryByReason={panel.editableEntryByReason}
          editableEntryByTxKey={panel.editableEntryByTxKey}
          fixTooltipLabel={fixTooltipLabel ?? t.panelFix.value}
          resolveBalanceTooltipLabel={resolveBalanceTooltipLabel ?? t.panelReviewBalances.value}
          showAllLabel={t.panelShowAll.value}
          showLessLabel={t.panelShowLess.value}
          extractTxKey={extractTxKey}
          onSelectWarning={panel.handleSelectWarning}
          onResolve={panel.handleResolve}
        />
        <ConvertDialog panel={panel} />
      </section>
      <CurrencyDrawer
        isOpen={
          panel.currencyPickerOpen && panel.selectedEntry !== null && panel.selectedDraft !== null
        }
        onClose={panel.handleCloseCurrencyPicker}
        currencySearch={panel.currencySearch}
        setCurrencySearch={panel.setCurrencySearch}
        selectedCurrencyItem={panel.selectedCurrencyItem}
        selectedMatchesSearch={panel.selectedMatchesSearch}
        currencyQuery={panel.currencyQuery}
        recentCurrencyItems={panel.recentCurrencyItems}
        allCurrencyItems={panel.allCurrencyItems}
        handleSelectCurrency={panel.handleSelectCurrency}
        zIndex={1400}
      />
    </>
  );
}
