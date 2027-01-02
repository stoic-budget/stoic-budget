/**
 * What a reading of a receipt's photo or scan left out, kept with the receipt's
 * validation issues as a code the app turns into words in the reader's
 * language: `scan_pages_not_read:<read>:<total>`,
 * `scan_page_unreadable:<page>`, `scan_more_than_one_receipt` and `scan_not_read`.
 */
export const pagesNotReadNote = (read: number, total: number) =>
  `scan_pages_not_read:${read}:${total}`;

export const pageUnreadableNote = (page: number) => `scan_page_unreadable:${page}`;

export const MORE_THAN_ONE_RECEIPT_NOTE = 'scan_more_than_one_receipt';

export const NOT_READ_NOTE = 'scan_not_read';

const READING_NOTE =
  /^scan_(?:pages_not_read:\d+:\d+|page_unreadable:\d+|more_than_one_receipt|not_read)$/;

/** Whether an issue is one of these notes, which outlive a re-check of the rows. */
export const isReadingNote = (issue: string): boolean => READING_NOTE.test(issue);
