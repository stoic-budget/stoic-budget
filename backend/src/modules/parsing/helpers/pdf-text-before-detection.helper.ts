import { PdfDamagedError, PdfUnreadableError } from '../../../common/utils/pdf-damaged.util';
import { PdfPasswordRequiredError } from '../../../common/utils/pdf-locked.util';
import { extractTextFromPdf } from '../../../common/utils/pdf-parser.util';
import type { Statement } from '../../../entities/statement.entity';
import { StatementRejected } from '../services/statement-rejected';

type ParsingDetails = NonNullable<Statement['parsingDetails']>;

/**
 * The PDF's text, read once before the bank is detected; undefined when the
 * reading fails and the parser is left to try its own ways. A PDF locked with
 * a password, one cut short or not a PDF at all, or a whole one nothing here
 * can open, stops here, in a second, as a statement that says so: every other
 * way (each bank's check, OCR) would spend minutes on it and end in an empty
 * statement.
 */
export async function pdfTextBeforeDetection(
  filePath: string,
  parsingDetails: ParsingDetails,
  addLog: (level: string, message: string) => void,
): Promise<string | undefined> {
  try {
    return await extractTextFromPdf(filePath);
  } catch (error) {
    if (error instanceof PdfPasswordRequiredError) {
      parsingDetails.passwordRequired = true;
      throw new StatementRejected({ message: error.message });
    }
    if (error instanceof PdfDamagedError) {
      parsingDetails.fileDamaged = true;
      throw new StatementRejected({ message: error.message });
    }
    if (error instanceof PdfUnreadableError) {
      parsingDetails.fileUnreadable = true;
      throw new StatementRejected({ message: error.message });
    }
    const message = error instanceof Error ? error.message : String(error);
    addLog('warn', `PDF text extraction failed before detection: ${message}`);
    return undefined;
  }
}

/** Why nothing could be read from the file, for the notice the user gets. */
export const unreadReason = ({
  passwordRequired,
  fileDamaged,
  fileUnreadable,
}: ParsingDetails) => ({ passwordRequired, fileDamaged, fileUnreadable });
