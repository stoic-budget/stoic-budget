import { Injectable, Logger } from '@nestjs/common';
import * as path from 'path';
import { createOcrWorker } from '../../../common/utils/ocr-worker.util';
import { rasterizePdfPage } from '../../../common/utils/pdf-rasterize.util';
import { parsePdf } from '../../../common/utils/pdf-text.util';
import type { ParsedDocument } from '../interfaces/parsed-document.interface';

export interface OcrResult {
  text: string;
  confidence: number;
  language?: string;
  preprocessed: boolean;
  /** A scanned PDF's pages that were read, and how many it has. */
  pagesRead?: number;
  pageCount?: number;
}

export interface OcrOptions {
  languages?: string[];
  preprocess?: boolean;
}

export interface SupportedLanguage {
  code: string;
  name: string;
  script: 'Latin' | 'Cyrillic' | 'CJK' | 'Arabic' | 'Devanagari' | 'Hebrew';
}

const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.tiff',
  '.tif',
  '.bmp',
  '.webp',
]);

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);

  private static readonly SUPPORTED_LANGUAGES: SupportedLanguage[] = [
    { code: 'eng', name: 'English', script: 'Latin' },
    { code: 'rus', name: 'Russian', script: 'Cyrillic' },
    { code: 'deu', name: 'German', script: 'Latin' },
    { code: 'fra', name: 'French', script: 'Latin' },
    { code: 'spa', name: 'Spanish', script: 'Latin' },
    { code: 'ita', name: 'Italian', script: 'Latin' },
    { code: 'por', name: 'Portuguese', script: 'Latin' },
    { code: 'chi_sim', name: 'Chinese (Simplified)', script: 'CJK' },
    { code: 'jpn', name: 'Japanese', script: 'CJK' },
    { code: 'kor', name: 'Korean', script: 'CJK' },
    { code: 'ara', name: 'Arabic', script: 'Arabic' },
    { code: 'heb', name: 'Hebrew', script: 'Hebrew' },
    { code: 'hin', name: 'Hindi', script: 'Devanagari' },
    { code: 'tur', name: 'Turkish', script: 'Latin' },
    { code: 'pol', name: 'Polish', script: 'Latin' },
    { code: 'ces', name: 'Czech', script: 'Latin' },
  ];

  /**
   * A receipt or an invoice is rarely longer, and each page takes seconds to
   * read; past this the pages are left unread and the receipt says so.
   */
  static readonly MAX_SCANNED_PDF_PAGES = 5;

  private static readonly SUPPORTED_CODES = new Set(
    OcrService.SUPPORTED_LANGUAGES.map(language => language.code),
  );

  isImageFile(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return SUPPORTED_IMAGE_EXTENSIONS.has(ext);
  }

  resolveLanguages(requested?: string[]): string[] {
    if (!requested || requested.length === 0) {
      return ['eng'];
    }

    const validLanguages = Array.from(
      new Set(requested.filter(code => code !== 'auto' && OcrService.SUPPORTED_CODES.has(code))),
    );

    return validLanguages.length > 0 ? validLanguages : ['eng'];
  }

  detectScriptFromText(text: string): SupportedLanguage['script'] {
    const counters: Record<SupportedLanguage['script'], number> = {
      Latin: 0,
      Cyrillic: 0,
      CJK: 0,
      Arabic: 0,
      Hebrew: 0,
      Devanagari: 0,
    };

    for (const char of text) {
      const code = char.codePointAt(0);
      if (!code) {
        continue;
      }

      if ((code >= 0x0041 && code <= 0x024f) || (code >= 0x1e00 && code <= 0x1eff)) {
        counters.Latin += 1;
      } else if (code >= 0x0400 && code <= 0x04ff) {
        counters.Cyrillic += 1;
      } else if (
        (code >= 0x4e00 && code <= 0x9fff) ||
        (code >= 0x3040 && code <= 0x30ff) ||
        (code >= 0xac00 && code <= 0xd7af)
      ) {
        counters.CJK += 1;
      } else if ((code >= 0x0600 && code <= 0x06ff) || (code >= 0x0750 && code <= 0x077f)) {
        counters.Arabic += 1;
      } else if (code >= 0x0590 && code <= 0x05ff) {
        counters.Hebrew += 1;
      } else if (code >= 0x0900 && code <= 0x097f) {
        counters.Devanagari += 1;
      }
    }

    let selectedScript: SupportedLanguage['script'] = 'Latin';
    let maxCount = 0;

    for (const [script, count] of Object.entries(counters) as Array<
      [SupportedLanguage['script'], number]
    >) {
      if (count > maxCount) {
        maxCount = count;
        selectedScript = script;
      }
    }

    return selectedScript;
  }

  getLanguagesForScript(script: SupportedLanguage['script'] | string): string[] {
    switch (script) {
      case 'Cyrillic':
        return ['rus'];
      case 'CJK':
        return ['chi_sim', 'jpn', 'kor'];
      case 'Arabic':
        return ['ara'];
      case 'Hebrew':
        return ['heb'];
      case 'Devanagari':
        return ['hin'];
      default:
        return ['eng'];
    }
  }

  async extractTextFromImage(imageBuffer: Buffer, options: OcrOptions = {}): Promise<OcrResult> {
    const { preprocess = true } = options;

    let processedBuffer = imageBuffer;
    if (preprocess) {
      processedBuffer = await this.preprocessImage(imageBuffer);
    }

    const shouldAutoDetect =
      !options.languages || options.languages.length === 0 || options.languages.includes('auto');

    if (shouldAutoDetect) {
      const initialResult = await this.runOcr(processedBuffer, ['eng']);
      const detectedScript = this.detectScriptFromText(initialResult.text);
      const detectedLanguages = this.getLanguagesForScript(detectedScript);

      if (detectedScript !== 'Latin') {
        const detectedResult = await this.runOcr(processedBuffer, detectedLanguages);
        return {
          ...detectedResult,
          language: detectedLanguages.join('+'),
          preprocessed: preprocess,
        };
      }

      return {
        ...initialResult,
        language: detectedLanguages.join('+'),
        preprocessed: preprocess,
      };
    }

    const languages = this.resolveLanguages(options.languages);
    const result = await this.runOcr(processedBuffer, languages);

    return {
      ...result,
      language: languages.join('+'),
      preprocessed: preprocess,
    };
  }

  private async runOcr(
    imageBuffer: Buffer,
    languages: string[],
  ): Promise<Pick<OcrResult, 'text' | 'confidence'>> {
    const langString = languages.join('+');

    const worker = await createOcrWorker(langString);

    try {
      const { data } = await worker.recognize(imageBuffer);
      const text = (data?.text || '').trim();
      const confidence = (data?.confidence || 0) / 100;

      this.logger.debug(
        `OCR extracted ${text.length} chars with confidence ${confidence.toFixed(2)} (${langString})`,
      );

      return {
        text,
        confidence,
      };
    } finally {
      await worker.terminate();
    }
  }

  async extractTextFromScannedPdf(pdfBuffer: Buffer, options: OcrOptions = {}): Promise<OcrResult> {
    const data = await parsePdf(pdfBuffer);
    const existingText = (data.text || '').trim();

    if (existingText.length > 100) {
      return {
        text: existingText,
        confidence: 0.95,
        preprocessed: false,
      };
    }

    this.logger.debug('PDF has minimal text; trying OCR fallback path');

    try {
      return await this.readPdfPages(pdfBuffer, data.numpages, options);
    } catch (error) {
      this.logger.warn('OCR fallback for scanned PDF failed', error);

      return {
        text: existingText,
        confidence: 0.3,
        preprocessed: false,
      };
    }
  }

  /**
   * The first pages of a scan, rendered and read one at a time so that only
   * one page image is held at once. The language found on page 1 is used for
   * the rest instead of being detected again on each. A page that cannot be
   * read after the first ends the reading there, keeping the pages before it.
   */
  private async readPdfPages(
    pdfBuffer: Buffer,
    pageCount: number,
    options: OcrOptions,
  ): Promise<OcrResult> {
    const pagesToRead = Math.min(Math.max(pageCount, 1), OcrService.MAX_SCANNED_PDF_PAGES);
    const pages: OcrResult[] = [];
    let pageOptions = options;
    for (let page = 1; page <= pagesToRead; page += 1) {
      let result: OcrResult;
      try {
        result = await this.extractTextFromImage(
          await rasterizePdfPage(pdfBuffer, page),
          pageOptions,
        );
      } catch (error) {
        if (page === 1) {
          throw error;
        }
        this.logger.warn(`OCR stopped at page ${page} of a scanned PDF`, error);
        break;
      }
      pages.push(result);
      if (page === 1 && result.text && result.language) {
        pageOptions = { ...options, languages: result.language.split('+') };
      }
    }

    // A blank back page is not read badly: it has nothing to read.
    const withText = pages.filter(page => page.text);
    return {
      text: withText.map(page => page.text).join('\n'),
      confidence: withText.reduce((sum, page) => sum + page.confidence, 0) / (withText.length || 1),
      language: pages[0].language,
      preprocessed: pages[0].preprocessed,
      pagesRead: pages.length,
      pageCount: Math.max(pageCount, pagesToRead),
    };
  }

  private async preprocessImage(buffer: Buffer): Promise<Buffer> {
    try {
      const sharp = (await import('sharp')).default;

      return await sharp(buffer).grayscale().normalize().sharpen({ sigma: 1.5 }).toBuffer();
    } catch (error) {
      this.logger.warn('Image preprocessing failed; using original image', error);
      return buffer;
    }
  }
}

/**
 * A document read from OCR's text: as sure as OCR was of the text, and naming
 * the pages of a scan that were left unread.
 */
export function withOcrReading(parsed: ParsedDocument, ocr: OcrResult): ParsedDocument {
  const { pagesRead, pageCount } = ocr;
  const unread =
    pagesRead && pageCount && pageCount > pagesRead
      ? [
          pagesRead === 1
            ? `Only page 1 of ${pageCount} was read`
            : `Only the first ${pagesRead} of ${pageCount} pages were read`,
        ]
      : [];
  return {
    ...parsed,
    extractionMethod: 'ocr_regex',
    confidence: Math.round(parsed.confidence * ocr.confidence * 100) / 100,
    language: ocr.language,
    validationIssues: [...parsed.validationIssues, ...unread],
  };
}
