import {
  extractTextAndLayoutFromPdf,
  type PdfTextRow,
} from '../../../common/utils/pdf-parser.util';
import {
  type LayoutTemplate,
  labelledBalance,
  layoutReading,
} from '../helpers/layout-template.helper';
import { stackedPair } from '../helpers/pdf-layout-stacked-header.helper';
import type { LayoutTransaction } from '../helpers/pdf-layout-table.helper';
import { taughtTableReader } from '../helpers/pdf-layout-taught-table.helper';
import { addsUp } from '../helpers/reading-score.helper';
import type { ParsedStatement } from '../interfaces/parsed-statement.interface';
import { GenericPdfParser } from './generic-pdf.parser';

/**
 * The generic reading with a workspace's taught layout on top: its headings
 * read before the built-in ones, its columns for a table without a header,
 * its skipped lines left out, and its balances read beside their labels.
 */
export class TaughtPdfParser extends GenericPdfParser {
  constructor(private readonly template: LayoutTemplate) {
    super();
    this.reading = layoutReading(template);
  }

  /**
   * Whether the file last parsed is of another layout: its pages print no
   * header like the marked one. A table marked under no header has nothing to
   * be told by, so there the reading must add up by the statement's figures.
   */
  isForeign = false;

  /** The rows of the file last parsed, as read, with their places on its pages. */
  get rowsRead(): readonly LayoutTransaction[] {
    return this.lastRead.rows;
  }

  async parse(filePath: string, cachedText?: string): Promise<ParsedStatement> {
    const parsed = await this.parseTaught(filePath, cachedText);
    const { header } = this.template;
    if (header && header.length > 1) {
      const isHeader = taughtTableReader({ header, columns: [] });
      // A header printed on two lines reads as one only with both put together.
      const { lines } = this.lastRead;
      const heads = (line: PdfTextRow | null) => line !== null && isHeader(line, null) !== null;
      this.isForeign = !lines.some(
        (line, at) => heads(line) || heads(stackedPair(line, lines[at + 1])),
      );
    } else {
      this.isForeign = header !== undefined && !addsUp(parsed);
    }
    return parsed;
  }

  private async parseTaught(filePath: string, cachedText?: string): Promise<ParsedStatement> {
    const read = await super.parse(filePath, cachedText);
    const parsed = this.template.institution
      ? { ...read, metadata: { ...read.metadata, institution: this.template.institution } }
      : read;
    const { start, end } = this.template.balances;
    if (!(start || end)) {
      return parsed;
    }
    const { rows } = await extractTextAndLayoutFromPdf(filePath);
    const balanceStart = labelledBalance(rows, start) ?? parsed.metadata.balanceStart;
    const balanceEnd = labelledBalance(rows, end) ?? parsed.metadata.balanceEnd;
    return { ...parsed, metadata: { ...parsed.metadata, balanceStart, balanceEnd } };
  }
}
