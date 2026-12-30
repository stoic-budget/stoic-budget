/**
 * A statement table row without a date of its own continues the row above:
 * its wrapped text goes into that row's purpose, ahead of the "КНП 859" code
 * the row was closed with, so the purpose still reads as one sentence.
 */
export function withContinuation(purpose: string, line: string): string {
  const knp = /(?:^|\s)КНП \S+$/.exec(purpose);
  const text = knp ? purpose.slice(0, knp.index) : purpose;
  return [text.trim(), line.trim(), knp?.[0].trim()].filter(Boolean).join(' ');
}
