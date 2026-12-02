'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useIntlayer } from '@/app/i18n';
import type { StatementParsingDetails } from '../editHelpers';
import { type DecimalMark, useDecimalMarkAnswer } from '../hooks/useDecimalMarkAnswer';

/** A figure with one mark before exactly three digits: "1,500", "12.345", ",500" (no whole part). */
const AMBIGUOUS = /^(\d*)([.,])(\d{3})$/;

/** The figure the file leaves open, from the parser's failed `decimal_mark` check. */
export function openFigure(checks: StatementParsingDetails['checks']): string | null {
  const example = checks?.find(check => check.code === 'decimal_mark' && !check.passed)?.detail
    ?.example;
  return example && AMBIGUOUS.test(example) ? example : null;
}

/**
 * Asks which mark is the decimal one in a file of a three-decimal currency
 * whose figures all read two ways, each choice worded with a figure of the
 * file. The answer reads the file again (the statement keeps it).
 */
export function DecimalMarkQuestion({
  statementId,
  checks,
  onRead,
}: {
  statementId: string;
  checks: StatementParsingDetails['checks'];
  onRead: () => void;
}): React.ReactElement | null {
  const t = useIntlayer('statementDecimalMarkQuestion');
  const { answering, error, answer } = useDecimalMarkAnswer(statementId, onRead, t.failed.value);
  const example = openFigure(checks);
  const match = example ? AMBIGUOUS.exec(example) : null;
  if (!(example && match)) {
    return null;
  }
  const [, whole, mark, fils] = match as unknown as [string, string, DecimalMark, string];
  const other: DecimalMark = mark === '.' ? ',' : '.';
  const choices: Array<{ decimalMark: DecimalMark; label: string }> = [
    { decimalMark: mark, label: t.asDecimal.value.replace('{value}', `${whole || '0'}.${fils}`) },
    { decimalMark: other, label: t.asGrouping.value.replace('{value}', `${whole}${fils}.000`) },
  ];
  return (
    <Box sx={{ mt: 1 }} data-testid="decimal-mark-question">
      <Typography variant="body2">{t.question.value.replace('{example}', example)}</Typography>
      <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
        {t.replaceNote}
      </Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 0.5 }}>
        {choices.map(choice => (
          <Button
            key={choice.decimalMark}
            color="inherit"
            size="small"
            variant="outlined"
            disabled={answering}
            onClick={() => answer(choice.decimalMark)}
          >
            {choice.label.replace('{example}', example)}
          </Button>
        ))}
      </Box>
      {answering ? (
        <Typography variant="body2" sx={{ mt: 0.5, color: 'var(--text-muted)' }}>
          {t.reading}
        </Typography>
      ) : null}
      {error ? (
        <Typography variant="body2" sx={{ mt: 0.5, color: 'var(--money-down)' }}>
          {error}
        </Typography>
      ) : null}
    </Box>
  );
}
