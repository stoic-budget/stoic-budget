import {
  assertReceiptFileSupported,
  validateFile,
} from '../../../common/utils/file-validator.util';
import { jpegFromHeic } from '../../../common/utils/heic-to-jpeg.util';

/** A file sent as a receipt, checked and, when it is a HEIC photo, turned into a JPEG. */
export async function prepareReceiptFile(file: Express.Multer.File): Promise<void> {
  validateFile(file, { allowEInvoiceXml: true, allowHeic: true });
  await jpegFromHeic(file);
  assertReceiptFileSupported(file);
}
