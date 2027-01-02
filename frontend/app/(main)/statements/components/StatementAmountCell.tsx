'use client';

import clsx from 'clsx';
import { useTheme } from 'next-themes';
import type React from 'react';
import { ChooseColumnsButton } from '@/app/components/choose-columns/ChooseColumnsButton';
import { canChooseColumns } from '@/app/components/choose-columns/choose-columns';
import { TeachHelp } from '@/app/components/pdf-teach/TeachHelp';
import { canTeach } from '@/app/components/pdf-teach/teach-utils';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { Spinner } from '@/app/components/ui/spinner';
import { useIntlayer, useLocale } from '@/app/i18n';
import { type UnreadFile, unreadFile, unreadWords } from '@/app/lib/unread-file';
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
    // A receipt with no amount read is no error: it says so in words (MissingAmount).
    danger: isNegativeAmount || hasError || (isMissingAmount && !isReceipt),
    showAmountLoader: !isReceipt && isPendingStatement && (isZeroAmountLabel || isMissingAmount),
  };
}

/**
 * A table file (CSV, XLSX) with not a single data line under its header, and no
 * row added by hand since: it says so in place of an amount, rather than look
 * like a statement. Lines the reader did not understand are data lines, so such
 * a file keeps Needs review. A file read before the count was kept, or of a kind
 * that keeps none, keeps Needs review too, and so does a PDF (it offers Teach).
 */
export function hasNoRows(statement: StatementListItem): boolean {
  const finished = ['completed', 'needs_review', 'parsed', 'validated'].includes(statement.status);
  if (!finished || statement.errorMessage || statement.source === 'scan') {
    return false;
  }
  if (statement.fileType === 'pdf') {
    return false;
  }
  return statement.parsingDetails?.totalLinesProcessed === 0 && statement.totalTransactions === 0;
}

/** A PDF locked with a password or damaged: nothing was read, so no figure shows. */
export const unreadOf = (statement: StatementListItem) => unreadFile(statement.parsingDetails);

export function StatusBadge({
  status,
  isProcessing,
  errorMessage,
  reviewFlagged = false,
  noRows = false,
  balanceMismatch = false,
  unread = null,
}: {
  status: string;
  isProcessing: boolean;
  errorMessage?: string | null;
  /** The row already says "To review" beside its name: no second badge for it. */
  reviewFlagged?: boolean;
  /** Read, but the file held no transactions: that is all there is to say. */
  noRows?: boolean;
  /** Held because the balance did not add up: only then is that what the row says. */
  balanceMismatch?: boolean;
  /** A PDF that gave nothing to read: what it needs, in place of "Error". */
  unread?: UnreadFile | null;
}) {
  const listText = useIntlayer('statementsListUi');
  if (unread) {
    const words = unreadWords(unread, listText);
    return (
      <span className="seneca-stmt-badge-with-why">
        <span className="seneca-stmt-badge seneca-stmt-badge--error">{words.status}</span>
        <span className="seneca-stmt-badge-why">{words.why}</span>
      </span>
    );
  }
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
      <span className="seneca-stmt-badge-with-why">
        <span className="seneca-stmt-badge seneca-stmt-badge--review">
          {listText.statusNeedsReview}
        </span>
        {balanceMismatch ? (
          <span className="seneca-stmt-badge-why">{listText.needsReviewWhy}</span>
        ) : null}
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

/** A receipt whose amount was not read: a dash with the reason, in place of a red "-". */
export function MissingAmount() {
  const listText = useIntlayer('statementsListUi');
  return (
    <span className="seneca-stmt-list-item__no-total" data-testid="statement-amount-missing">
      {'\u2014'} · {listText.amountNotRead}
    </span>
  );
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
  const { danger, showAmountLoader, isMissingAmount } = amountState(
    statement,
    amountLabel,
    isReceipt,
  );
  const noRows = hasNoRows(statement);
  const { locale } = useLocale();
  const listText = useIntlayer('statementsListUi');
  // Rows in several currencies add up to no total: say which currencies, in place of a bare dash.
  const currencies = statement.transactionSummary?.currencies ?? [];
  const noTotal =
    amountLabel === '\u2014' && currencies.length > 1
      ? `${new Intl.ListFormat(locale, { type: 'conjunction' }).format(currencies)} \u00b7 ${listText.noSingleTotal.value}`
      : null;
  const { figure: amountFigure, currency: amountCurrency } = splitAmountLabel(
    noRows || unreadOf(statement) ? '' : amountLabel,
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
      ) : canChooseColumns(statement) ? (
        <ChooseColumnsButton statementId={statement.id} />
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
          ) : noTotal ? (
            <span className="seneca-stmt-list-item__no-total">{noTotal}</span>
          ) : isReceipt && isMissingAmount ? (
            <MissingAmount />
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
          balanceMismatch={
            statement.parsingDetails?.validation?.reasonCodes?.includes('balance_mismatch') ?? false
          }
          unread={unreadOf(statement)}
        />
      </div>
    </div>
  );
}
