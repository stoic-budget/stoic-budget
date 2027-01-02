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

const PAGE_NUMBER =
  /^(?:(?:страница|стр\.?|page|seite|strana|лист|бет):?\s*\d+(?:\s*(?:из|of|von|z|\/)\s*\d+)?|\d+-бет|\d+\s*(?:из|of|\/)\s*\d+|-\s*\d+\s*-)$/i;

const filled = (row: string[]) => row.some(Boolean);

/**
 * The rows under a statement table's header, and for each of them whether it
 * continues the dated row above. A table without ruling lines also carries
 * page furniture between its rows, and that never joins a purpose: a page
 * number, and any row that stood before the first dated row and comes back
 * (the heading on one line or two, the page title above it).
 *
 * The text reader leaves an empty row at each gap wider than its tolerance.
 * Where wrapped lines mostly sit right under their row, or right above a dated
 * one (centred cells), line spacing is tight and a gap parts two payments: it ends the continuation, so a footer or the
 * next payment's first line stays out. A gap next to page furniture ends
 * nothing, so a row split by a page break keeps its rest. With looser spacing
 * there is a gap between every two lines, and a gap ends nothing.
 *
 * The rows stop before the first one that holds a stop word ("итого").
 */
export function readAfterHeader(
  rows: string[][],
  header: string[],
  isDated: (row: string[]) => boolean,
  stopWords: string[],
): { body: string[][]; carries: boolean[] } {
  const at = rows.indexOf(header) + 1;
  const end = rows.findIndex(
    (row, index) =>
      index >= at && stopWords.some(word => row.join(' ').toLowerCase().includes(word)),
  );
  const body = rows.slice(at, end < 0 ? undefined : end);
  const dated = body.map(isDated);
  const first = dated.indexOf(true);
  const leadIn = new Set(rows.slice(0, at + Math.max(first, 0)).map(row => row.join('|')));
  const furniture = (row: string[] | undefined) =>
    !!row && (leadIn.has(row.join('|')) || PAGE_NUMBER.test(row.filter(Boolean).join(' ')));
  const wrapped = (index: number) =>
    first >= 0 && index > first && !dated[index] && filled(body[index]) && !furniture(body[index]);
  // The nearest row with text before or after `index`, gaps skipped.
  const near = (index: number, step: number) => {
    let next = index + step;
    while (body[next] && !filled(body[next])) {
      next += step;
    }
    return body[next];
  };
  const wraps = body.map((_, index) => index).filter(wrapped);
  const touching = wraps.filter(
    index => dated[index + 1] || (filled(body[index - 1]) && !furniture(body[index - 1])),
  );
  const tight = touching.length * 2 >= wraps.length;

  let open = false;
  const carries = body.map((row, index) => {
    if (dated[index]) {
      open = true;
      return false;
    }
    const partsPayments = !(furniture(near(index, -1)) || furniture(near(index, 1)));
    if (!filled(row) && tight && partsPayments) {
      open = false;
    }
    return open && wrapped(index);
  });
  return { body, carries };
}
