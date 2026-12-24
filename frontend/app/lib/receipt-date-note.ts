/**
 * The note the server keeps with a receipt whose date reads both ways
 * ("07/08/2026"): `date_order_guessed:<read>:<the other reading>`, both
 * YYYY-MM-DD.
 */
export type DateOrderNote = { read: string; other: string };

const DATE_ORDER_GUESSED = /^date_order_guessed:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;

export function parseDateOrderNote(issue: string): DateOrderNote | null {
  const match = DATE_ORDER_GUESSED.exec(issue);
  return match ? { read: match[1], other: match[2] } : null;
}

export function dateOrderNoteOf(issues: readonly string[] | undefined): DateOrderNote | null {
  for (const issue of issues ?? []) {
    const note = parseDateOrderNote(issue);
    if (note) {
      return note;
    }
  }
  return null;
}

/** A template's `{name}` places filled in. */
export function fillNote(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}
