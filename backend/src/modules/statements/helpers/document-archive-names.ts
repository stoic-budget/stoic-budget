import * as path from 'node:path';
import { sanitizeArchiveEntryName } from '../../../common/utils/filename.util';

/** What a document's place in the archive is made of. */
export interface ArchivedDocument {
  /** The document's own day, YYYY-MM-DD; null when it has none. */
  day: string | null;
  /** The shop, or the bank for a statement. */
  vendor: string;
  /** With the dot; empty when the file has none. */
  extension: string;
}

const NO_DATE_FOLDER = 'no-date';
const MAX_VENDOR_LENGTH = 80;

/**
 * A vendor as one folder or file name on any system: the separators and the
 * characters Windows refuses become "-" (the sanitiser would keep only what
 * follows the last slash), and no dots at the ends ("..", a hidden file).
 */
function vendorName(vendor: string): string {
  const plain = vendor
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) {
    return '';
  }
  const cut = [...plain].slice(0, MAX_VENDOR_LENGTH).join('');
  return sanitizeArchiveEntryName(cut)
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .normalize('NFC');
}

/**
 * Names the files of one archive: `2026-12/ACME/2026-12-14 ACME.pdf`, the
 * undated ones under `no-date/ACME/ACME.pdf`. A name already taken gets " (2)",
 * also when only its case differs: Windows and macOS would write one over the other.
 */
export function documentArchiveNames(): (document: ArchivedDocument) => string {
  const taken = new Set<string>();
  return ({ day, vendor, extension }) => {
    const name = vendorName(vendor) || 'document';
    const folder = `${day ? day.slice(0, 7) : NO_DATE_FOLDER}/${name}`;
    const stem = day ? `${day} ${name}` : name;
    const ending = /^\.[a-z0-9]{1,8}$/i.test(extension) ? extension : '';
    let entry = `${folder}/${stem}${ending}`;
    for (let n = 2; taken.has(entry.toLowerCase()); n++) {
      entry = `${folder}/${stem} (${n})${ending}`;
    }
    taken.add(entry.toLowerCase());
    return entry;
  };
}

/** The day a stored date says, or null: a receipt's date is free text in its parsed data. */
export function dayOf(value: string | null | undefined): string | null {
  const day = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?!\d)/.exec(value ?? '');
  return day ? day[0] : null;
}

/** The file's name without its extension: what names a document nobody else names. */
export const fileStem = (fileName: string): string => path.parse(fileName).name;
