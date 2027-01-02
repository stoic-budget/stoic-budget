/** What scripts/pdfplumber_parser.py exits with when the file is cut short or is not a PDF. */
export const PDF_DAMAGED_EXIT_CODE = 11;
/** What it exits with when the file is whole but nothing on the server can open it. */
export const PDF_UNREADABLE_EXIT_CODE = 12;

/**
 * A file cut short during a download, or not a PDF at all. There is no whole
 * statement to read, by OCR either, so reading stops here. A PDF that opens
 * but fails on one page is not this.
 */
export class PdfDamagedError extends Error {
  constructor() {
    super("This PDF is damaged and can't be read");
    this.name = 'PdfDamagedError';
  }
}

/**
 * A whole PDF (it ends as a PDF does) that neither pdfminer nor PDFium can
 * open, though a PDF viewer may: printed from a viewer to a new PDF, it reads.
 */
export class PdfUnreadableError extends Error {
  constructor() {
    super("This PDF can't be read here");
    this.name = 'PdfUnreadableError';
  }
}
