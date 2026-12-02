/** How a money total over several currencies says it was converted (#648). */
export interface ConvertedLabels {
  /** "at today's rate" */
  atTodayRate: string;
  /** "no rate for {{codes}}" */
  noRateFor: string;
}

/** "at today's rate", and the currencies left out for want of a rate, if any. */
export function convertedNote(labels: ConvertedLabels, missing?: readonly string[]): string {
  return missing?.length
    ? `${labels.atTodayRate} · ${labels.noRateFor.replace('{{codes}}', missing.join(', '))}`
    : labels.atTodayRate;
}
