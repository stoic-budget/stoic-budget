/** What scripts/pdfplumber_parser.py exits with when the file does not open as a PDF. */
export const PDF_DAMAGED_EXIT_CODE = 11;

/**
 * A file that does not open as a PDF: cut short during a download, damaged,
 * or not a PDF at all. It has no page to read, by OCR either, so reading
 * stops here. A PDF that opens but fails on one page is not this.
 */
export class PdfDamagedError extends Error {
  constructor() {
    super("This PDF is damaged and can't be read");
    this.name = 'PdfDamagedError';
  }
}
