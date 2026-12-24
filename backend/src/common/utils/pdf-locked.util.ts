/** What scripts/pdfplumber_parser.py exits with when the PDF does not open without its password. */
export const PDF_PASSWORD_EXIT_CODE = 10;

/**
 * A PDF that does not open without its password. Nothing in it can be read,
 * by OCR either, so reading stops here. A lock only against editing or
 * printing is not this: such a file opens as any other.
 */
export class PdfPasswordRequiredError extends Error {
  constructor() {
    super('This PDF is locked with a password');
    this.name = 'PdfPasswordRequiredError';
  }
}
