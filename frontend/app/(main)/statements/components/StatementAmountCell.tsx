'use client';

import clsx from 'clsx';
import { useTheme } from 'next-themes';
import type React from 'react';
import { TeachHelp } from '@/app/components/pdf-teach/TeachHelp';
import { canTeach } from '@/app/components/pdf-teach/teach-utils';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { Spinner } from '@/app/components/ui/spinner';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import { splitAmountLabel } from './filters/amount-view';
import type { StatementListItem } from './StatementsListItem';

/** How a row's amount shows: in red, as a spinner while it is read, or not at all. */
export function amountState(statement: StatementListItem, amountLabel: string, isReceipt: boolean) {
  const hasError = !!statement.errorMessage || statement.status === 'error';
  const isPendingStatement = statement.status === 'uploaded' || statement.status === 'processing';
  const isZeroAmountLabel = /^0(?:[.,]0+)?\D*$/.test(amountLabel.replace(/\s+/g, ''));
  const isNegativeAmount = amountLabel.startsWith('-') && amountLabel !== '-';
  const isMissingAmount = amountLabel === '-';
  return {
    isPendingStatement,
    isZeroAmountLabel,
    isMissingAmount,
    danger: isNegativeAmount || hasError || isMissingAmount,
    showAmountLoader: !isReceipt && isPendingStatement && (isZeroAmountLabel || isMissingAmount),
  };
}

/**
 * A table file (CSV and the like) the reader found not a single row in, such as
 * a CSV with only its header line: it says so in place of an amount, rather than
 * look like a statement. Decided by what the parse found, not by the rows left
 * now (a person may have deleted them all). Not when rows were found and then
 * rejected (`no_rows_kept`: that needs review), and never on a PDF, which offers
 * Teach instead.
 */
export function hasNoRows(statement: StatementListItem): boolean {
  const finished = ['completed', 'needs_review', 'parsed', 'validated'].includes(statement.status);
  if (!finished || statement.errorMessage || statement.source === 'scan') {
    return false;
  }
  if (statement.fileType === 'pdf' || canTeach(statement)) {
    return false;
  }
  const details = statement.parsingDetails;
  const reasons = details?.validation?.reasonCodes ?? [];
  if (reasons.includes('no_rows_kept')) {
    return false;
  }
  const foundNone = details?.transactionsFound === 0 && !details.droppedSamples?.length;
  return foundNone || reasons.includes('nothing_extracted');
}

export function StatusBadge({
  status,
  isProcessing,
  errorMessage,
  reviewFlagged = false,
  noRows = false,
}: {
  status: string;
  isProcessing: boolean;
  errorMessage?: string | null;
  /** The row already says "To review" beside its name: no second badge for it. */
  reviewFlagged?: boolean;
  /** Read, but the file held no transactions: that is all there is to say. */
  noRows?: boolean;
}) {
  const listText = useIntlayer('statementsListUi');
  if (errorMessage || status === 'error') {
    return (
      <span className="seneca-stmt-badge seneca-stmt-badge--error">{listText.statusError}</span>
    );
  }
  // While it is read the amount column already spins: no badge on top of it.
  if (isProcessing || status === 'processing' || status === 'uploaded') {
    return null;
  }
  if (noRows) {
    return (
      <span className="seneca-stmt-badge seneca-stmt-badge--completed">
        {listText.noTransactionsInFile}
      </span>
    );
  }
  // Parsed, but the balance did not reconcile: held out of analytics until a user
  // confirms it on the statement page.
  if (status === 'needs_review') {
    if (reviewFlagged) {
      return null;
    }
    return (
      <span className="seneca-stmt-badge seneca-stmt-badge--review">
        {listText.statusNeedsReview}
      </span>
    );
  }
  if (status === 'completed' || status === 'parsed' || status === 'validated') {
    return (
      <span className="seneca-stmt-badge seneca-stmt-badge--completed">
        {listText.statusCompleted}
      </span>
    );
  }
  return null;
}

/** In place of the amount of a statement the parser could not read: teach it the layout. */
export function TeachButton({ onTeach }: { onTeach: () => void }) {
  const t = useIntlayer('pdfTeach');
  return (
    <span className="seneca-pdf-teach__teach-cell">
      <button
        type="button"
        className="seneca-pdf-teach__teach-btn"
        data-testid="statement-teach"
        onClick={event => {
          event.stopPropagation();
          onTeach();
        }}
      >
        {t.teachButton}
      </button>
      <TeachHelp />
    </span>
  );
}

/**
 * The amount column: the statement's sum, a spinner while it is read, or,
 * when the parser could not read it (canTeach), nothing but a Teach button.
 */
export function StatementAmountCell({
  statement,
  amountLabel,
  isReceipt,
  isProcessing,
  reviewFlagged,
  onTeach,
}: {
  statement: StatementListItem;
  amountLabel: string;
  isReceipt: boolean;
  isProcessing: boolean;
  reviewFlagged?: boolean;
  onTeach: () => void;
}): React.JSX.Element {
  const { resolvedTheme } = useTheme();
  const c = resolvedTheme === 'dark' ? tokens.dark.color : tokens.color;
  const { danger, showAmountLoader } = amountState(statement, amountLabel, isReceipt);
  const noRows = hasNoRows(statement);
  const { figure: amountFigure, currency: amountCurrency } = splitAmountLabel(
    noRows ? '' : amountLabel,
  );
  return (
    <div
      style={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      {canTeach(statement) ? (
        <TeachButton onTeach={onTeach} />
      ) : (
        <span
          className={clsx('seneca-stmt-list-item__amount', PRIVATE_CLASS)}
          style={{
            color: danger ? c.danger : c.ink900,
            whiteSpace: amountFigure.includes('\n') ? 'pre-line' : undefined,
          }}
        >
          {showAmountLoader ? (
            <Spinner style={{ width: 16, height: 16, color: c.ink400 }} />
          ) : (
            <>
              {amountFigure}
              {amountCurrency ? (
                <span className="seneca-stmt-list-item__currency"> {amountCurrency}</span>
              ) : null}
            </>
          )}
        </span>
      )}
      <div
        style={{ marginTop: 2, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}
      >
        <StatusBadge
          status={statement.status}
          isProcessing={isProcessing}
          errorMessage={statement.errorMessage}
          reviewFlagged={reviewFlagged}
          noRows={noRows}
        />
      </div>
    </div>
  );
}
