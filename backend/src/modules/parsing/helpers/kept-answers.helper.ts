import type { Statement } from '../../../entities/statement.entity';

/**
 * What a statement's parsing details hold from before and stays through a
 * fresh read: the person's choices, not the reading's findings.
 */
export function keptAnswers(
  details: Statement['parsingDetails'],
): Pick<
  NonNullable<Statement['parsingDetails']>,
  'manualCategorySelectionRequired' | 'decimalMark' | 'bankSync' | 'uploadBranchId'
> {
  return {
    ...(details?.manualCategorySelectionRequired === true && {
      manualCategorySelectionRequired: true,
    }),
    decimalMark: details?.decimalMark,
    // Not an answer, but where the file came from: a fresh read does not change it.
    ...(details?.bankSync === true && { bankSync: true }),
    ...(details?.uploadBranchId && { uploadBranchId: details.uploadBranchId }),
  };
}
