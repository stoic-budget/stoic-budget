import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BadRequestException } from '@nestjs/common';
import { jpegFromHeic } from '@/common/utils/heic-to-jpeg.util';
import { resolveUploadsDir } from '@/common/utils/uploads.util';
import {
  assertReceiptFileSupported,
  getFileTypeFromMime,
  isEInvoiceXml,
  resolveFileType,
  unlinkAll,
  validateFile,
  validateFiles,
} from '@/common/utils/file-validator.util';

// Fixtures must live inside the real uploads directory: the module under
// test only trusts (reads/deletes) paths within it, matching what Multer's
// diskStorage actually produces in production — see file-validator.util.ts.
function makeTempDir(prefix: string): string {
  const dir = path.join(resolveUploadsDir(), `${prefix}-${randomUUID()}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function makeFile(overrides: Partial<Express.Multer.File>): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'test',
    encoding: '7bit',
    mimetype: 'application/pdf',
    size: 1024,
    destination: '',
    filename: '',
    path: '',
    buffer: Buffer.alloc(0),
    stream: undefined as never,
    ...overrides,
  };
}

describe('validateFile', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir('file-validator');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const writeFile = (name: string, content: Buffer | string) => {
    const filePath = path.join(tmpDir, name);
    fs.writeFileSync(filePath, content);
    return filePath;
  };

  it('rejects a zero-byte file as empty, whatever its type', () => {
    const csvPath = writeFile('empty.csv', '');
    const file = makeFile({ mimetype: 'text/csv', originalname: 'empty.csv', path: csvPath, size: 0 });

    expect(() => validateFile(file)).toThrow(
      expect.objectContaining({ response: expect.objectContaining({ code: 'FILE_EMPTY' }) }),
    );
  });

  it('rejects a missing file', () => {
    expect(() => validateFile(undefined as unknown as Express.Multer.File)).toThrow(
      BadRequestException,
    );
  });

  it('rejects a file over the size limit', () => {
    const file = makeFile({ size: 11 * 1024 * 1024 });
    expect(() => validateFile(file)).toThrow(BadRequestException);
  });

  it('rejects a disallowed mimetype', () => {
    const file = makeFile({ mimetype: 'application/x-msdownload' });
    expect(() => validateFile(file)).toThrow(BadRequestException);
  });

  describe('a HEIC photo', () => {
    const heicCode = expect.objectContaining({
      response: expect.objectContaining({ code: 'FILE_HEIC_UNSUPPORTED' }),
    });
    const heicBytes = () =>
      fs.readFileSync(path.join(__dirname, '../../../fixtures/images/acme-receipt.heic'));

    it('is let through on a receipt route, found by its bytes whatever type it came with', () => {
      const heicPath = writeFile('photo.heic', heicBytes());
      for (const [mimetype, originalname] of [
        ['image/heic', 'IMG_0001.HEIC'],
        ['application/octet-stream', 'IMG_0001'],
        ['', 'photo'],
      ]) {
        const file = makeFile({ mimetype, originalname, path: heicPath });
        expect(() => validateFile(file, { allowHeic: true })).not.toThrow();
      }
    });

    it('meets the type check on a route that does not read one, not "could not be read"', () => {
      const file = makeFile({
        mimetype: 'image/heic',
        originalname: 'IMG_0001.HEIC',
        path: writeFile('photo.heic', heicBytes()),
      });
      expect(() => validateFile(file)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: 'FILE_TYPE_NOT_ALLOWED_LIST' }),
        }),
      );
    });

    it('is not what a JPEG named .HEIC and sent as image/jpeg is: that is accepted as the JPEG', async () => {
      const jpegPath = writeFile('IMG_0001.HEIC', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]));
      const file = makeFile({ mimetype: 'image/jpeg', originalname: 'IMG_0001.HEIC', path: jpegPath });
      expect(() => validateFile(file)).not.toThrow();
      // The receipt routes' whole sequence: checked, left as it is, taken as a receipt.
      expect(() => validateFile(file, { allowEInvoiceXml: true, allowHeic: true })).not.toThrow();
      await jpegFromHeic(file);
      expect(() => assertReceiptFileSupported(file)).not.toThrow();
      expect([file.path, file.mimetype]).toEqual([jpegPath, 'image/jpeg']);
    });

    it('is a JPEG, PNG or WebP whenever its bytes are one, whatever type or name it came with', async () => {
      const images = {
        'image/jpeg': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]),
        'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
        'image/webp': Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1'),
      };
      for (const [actual, bytes] of Object.entries(images)) {
        // A browser types a renamed file by its extension; some send no type at all.
        for (const mimetype of ['image/heic', 'image/heif', '', 'application/octet-stream']) {
          const file = makeFile({
            mimetype,
            originalname: 'IMG_0001.HEIC',
            // Multer stores an untyped or octet-stream upload as .bin.
            path: writeFile(`${randomUUID()}${mimetype.startsWith('image/') ? '.heic' : '.bin'}`, bytes),
          });
          expect(() => validateFile(file, { allowEInvoiceXml: true, allowHeic: true })).not.toThrow();
          expect(file.mimetype, `${actual} sent as "${mimetype}"`).toBe(actual);
          // Stored and named as what it is: OCR and copies go by the extension.
          const extension = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[actual];
          expect(path.extname(file.path)).toBe(extension);
          expect(fs.existsSync(file.path)).toBe(true);
          expect(file.originalname).toBe(`IMG_0001${extension}`);
          await jpegFromHeic(file);
          expect(() => assertReceiptFileSupported(file)).not.toThrow();
        }
      }
    });

    it('replaces an image extension already in the name, not adds to it', () => {
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
      const file = makeFile({
        mimetype: 'image/heic',
        originalname: 'scan.jpeg',
        path: writeFile(`${randomUUID()}-scan.jpeg`, jpeg),
      });

      validateFile(file, { allowEInvoiceXml: true, allowHeic: true });

      expect(file.originalname).toBe('scan.jpg');
      expect(path.basename(file.path)).toMatch(/-scan\.jpg$/);
      expect(fs.existsSync(file.path)).toBe(true);
    });

    it('never moves a retyped file over another file', () => {
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
      const name = `${randomUUID()}-receipt`;
      const other = writeFile(`${name}.jpg`, 'another member\'s receipt');
      const file = makeFile({
        mimetype: 'image/heic',
        originalname: 'receipt.HEIC',
        path: writeFile(`${name}.heic`, jpeg),
      });

      validateFile(file, { allowEInvoiceXml: true, allowHeic: true });

      expect(fs.readFileSync(other, 'utf8')).toBe("another member's receipt");
      expect(path.basename(file.path)).toBe(`${name}-2.jpg`);
      expect(fs.readFileSync(file.path)).toEqual(jpeg);
      expect(fs.existsSync(path.join(path.dirname(other), `${name}.heic`))).toBe(false);
    });

    it('is refused when only its type or name says HEIC, not its bytes', () => {
      const gifPath = writeFile('not-heic.heic', Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1'));
      expect(() =>
        validateFile(makeFile({ mimetype: 'image/heic', originalname: 'a.HEIC', path: gifPath }), {
          allowHeic: true,
        }),
      ).toThrow(heicCode);
      // Some browsers send no type for one: the name tells.
      expect(() =>
        validateFile(makeFile({ mimetype: 'application/octet-stream', originalname: 'IMG_0002.heif' }), {
          allowHeic: true,
        }),
      ).toThrow(heicCode);
    });
  });

  it('accepts a real PDF whose content matches its declared mimetype', () => {
    const filePath = writeFile('real.pdf', '%PDF-1.4\n%stub\n');
    const file = makeFile({ mimetype: 'application/pdf', path: filePath });
    expect(() => validateFile(file)).not.toThrow();
  });

  it('rejects a payload declared as PDF whose content is not a PDF', () => {
    const filePath = writeFile('fake.pdf', '<html><body>not a pdf</body></html>');
    const file = makeFile({ mimetype: 'application/pdf', path: filePath });
    expect(() => validateFile(file)).toThrow(BadRequestException);
  });

  it('rejects a payload declared as PNG whose content is actually a JPEG', () => {
    const filePath = writeFile('fake.png', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
    const file = makeFile({ mimetype: 'image/png', path: filePath });
    expect(() => validateFile(file)).toThrow(BadRequestException);
  });

  it('accepts a real XLSX (ZIP-signed) file', () => {
    const filePath = writeFile(
      'real.xlsx',
      Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
    );
    const file = makeFile({
      mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      path: filePath,
    });
    expect(() => validateFile(file)).not.toThrow();
  });

  it('does not signature-check CSV (no reliable magic bytes)', () => {
    const filePath = writeFile('data.csv', 'Date,Amount\n01.01.2024,100\n');
    const file = makeFile({ mimetype: 'text/csv', path: filePath });
    expect(() => validateFile(file)).not.toThrow();
  });

  it('takes a .csv that Windows declared as Excel for the CSV it is', () => {
    const filePath = writeFile('statement.csv', 'Date,Amount\n01.01.2024,100\n');
    const file = makeFile({
      mimetype: 'application/vnd.ms-excel',
      originalname: 'statement.csv',
      path: filePath,
    });
    expect(() => validateFile(file)).not.toThrow();
    expect(resolveFileType(file)).toBe('csv');
  });

  it.each([
    'text/comma-separated-values',
    'text/plain',
    'application/octet-stream',
    'text/x-csv',
    'application/csv',
    'application/x-csv',
  ])('takes a .csv the browser declared as %s for the CSV it is', mimetype => {
    const filePath = writeFile('statement.csv', 'Date,Amount\n01.01.2024,100\n');
    const file = makeFile({ mimetype, originalname: 'statement.csv', path: filePath });
    expect(() => validateFile(file)).not.toThrow();
    expect(resolveFileType(file)).toBe('csv');
  });

  it.each([
    ['an OLE workbook', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])],
    ['a ZIP workbook', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])],
    ['a PDF', Buffer.from('%PDF-1.4\n%stub\n')],
  ])('does not take %s named .csv for a CSV', (_kind, content) => {
    const filePath = writeFile('statement.csv', content);
    for (const mimetype of ['text/comma-separated-values', 'text/plain', 'application/octet-stream']) {
      const file = makeFile({ mimetype, originalname: 'statement.csv', path: filePath });
      expect(() => validateFile(file)).toThrow(BadRequestException);
      expect(resolveFileType(file)).not.toBe('csv');
    }
  });

  it.each([
    ['an ELF binary', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00])],
    ['a JPEG', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])],
    ['an HTML page', Buffer.from('<html><body><script>alert(1)</script></body></html>')],
    ['an OFX statement', Buffer.from('OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1></BANKMSGSRSV1></OFX>')],
  ])('does not take %s named .csv for a CSV', (_kind, content) => {
    const filePath = writeFile('statement.csv', content);
    for (const mimetype of ['text/plain', 'application/octet-stream']) {
      const file = makeFile({ mimetype, originalname: 'statement.csv', path: filePath });
      expect(() => validateFile(file)).toThrow(BadRequestException);
      expect(resolveFileType(file)).not.toBe('csv');
    }
  });

  it.each([
    ['UTF-16 with a byte-order mark', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Date,Amount\n01.01.2024,100\n', 'utf16le')])],
    ['Windows-1251', Buffer.from([0xcf, 0xeb, 0xe0, 0xf2, 0xe5, 0xe6, 0x2c, 0x31, 0x30, 0x30, 0x0a])],
    ['tab-separated with CRLF', Buffer.from('Date\tAmount\r\n01.01.2024\t100\r\n')],
  ])('still takes a %s .csv under text/plain', (_kind, content) => {
    const filePath = writeFile('statement.csv', content);
    const file = makeFile({ mimetype: 'text/plain', originalname: 'statement.csv', path: filePath });
    expect(() => validateFile(file)).not.toThrow();
    expect(resolveFileType(file)).toBe('csv');
  });

  it('does not take a .csv it cannot read for a CSV under a loose type', () => {
    const file = makeFile({ mimetype: 'text/plain', originalname: 'statement.csv', path: '' });
    expect(() => validateFile(file)).toThrow(BadRequestException);
  });

  it('still refuses plain text that is no .csv and no statement format', () => {
    const filePath = writeFile('notes.txt', 'Date,Amount\n01.01.2024,100\n');
    const file = makeFile({ mimetype: 'text/plain', originalname: 'notes.txt', path: filePath });
    expect(() => validateFile(file)).toThrow(BadRequestException);
  });

  it('still rejects text declared as Excel under an .xls name', () => {
    const filePath = writeFile('statement.xls', 'Date,Amount\n01.01.2024,100\n');
    const file = makeFile({
      mimetype: 'application/vnd.ms-excel',
      originalname: 'statement.xls',
      path: filePath,
    });
    expect(() => validateFile(file)).toThrow(BadRequestException);
  });

  it('skips the signature check when no file path is available (e.g. memory storage)', () => {
    const file = makeFile({ mimetype: 'application/pdf', path: '' });
    expect(() => validateFile(file)).not.toThrow();
  });

  it('skips the signature check (rather than throwing) when the path does not exist on disk', () => {
    const file = makeFile({ mimetype: 'application/pdf', path: '/tmp/does-not-exist-12345.pdf' });
    expect(() => validateFile(file)).not.toThrow();
  });

  it('does not read a path outside the uploads directory even if it exists on disk', () => {
    // Multer's diskStorage never produces a path outside the uploads root,
    // but validateFile must not take that on faith — a file.path pointing
    // elsewhere is skipped (not opened) rather than trusted.
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-uploads-'));
    try {
      const outsidePath = path.join(outsideDir, 'fake.pdf');
      fs.writeFileSync(outsidePath, '<html>not a pdf</html>');
      const file = makeFile({ mimetype: 'application/pdf', path: outsidePath });
      // Signature check is skipped for an out-of-bounds path, so a mismatched
      // (non-PDF) payload does NOT get caught — but it also doesn't throw or
      // read the file, which is the property under test.
      expect(() => validateFile(file)).not.toThrow();
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});

describe('isEInvoiceXml', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir('einvoice');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const xmlFile = (content: string) => {
    const filePath = path.join(tmpDir, 'doc.xml');
    fs.writeFileSync(filePath, content);
    return { path: filePath };
  };

  it('finds a UBL invoice root past the declaration and a comment', () => {
    const file = xmlFile('<?xml version="1.0"?><!-- note --><ubl:Invoice xmlns:ubl="urn:x">');
    expect(isEInvoiceXml(file)).toBe(true);
  });

  it('ignores an invoice element that only appears inside a comment', () => {
    const file = xmlFile('<?xml version="1.0"?><!-- <Invoice> --><Document>');
    expect(isEInvoiceXml(file)).toBe(false);
  });
});

describe('validateFiles / unlinkAll', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir('file-validator-batch');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('leaves every file on disk when the whole batch is valid', async () => {
    const goodPath = path.join(tmpDir, 'good.pdf');
    fs.writeFileSync(goodPath, '%PDF-1.4\n');
    const files = [makeFile({ mimetype: 'application/pdf', path: goodPath, size: 10 })];

    await expect(validateFiles(files)).resolves.toBeUndefined();
    expect(fs.existsSync(goodPath)).toBe(true);
  });

  it('deletes every file in the batch when one of them fails validation', async () => {
    const goodPath = path.join(tmpDir, 'good.pdf');
    const badPath = path.join(tmpDir, 'bad.pdf');
    fs.writeFileSync(goodPath, '%PDF-1.4\n');
    fs.writeFileSync(badPath, 'not a pdf at all');

    const files = [
      makeFile({ mimetype: 'application/pdf', path: goodPath, size: 10 }),
      makeFile({ mimetype: 'application/pdf', path: badPath, size: 10 }),
    ];

    await expect(validateFiles(files)).rejects.toThrow(BadRequestException);
    expect(fs.existsSync(goodPath)).toBe(false);
    expect(fs.existsSync(badPath)).toBe(false);
  });

  it('unlinkAll removes all listed files and ignores already-missing ones', async () => {
    const p1 = path.join(tmpDir, 'a.tmp');
    fs.writeFileSync(p1, 'x');
    const files = [makeFile({ path: p1 }), makeFile({ path: path.join(tmpDir, 'missing.tmp') })];

    await expect(unlinkAll(files)).resolves.toBeUndefined();
    expect(fs.existsSync(p1)).toBe(false);
  });

  it('unlinkAll never deletes a path outside the uploads directory', async () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-uploads-'));
    try {
      const outsidePath = path.join(outsideDir, 'unrelated.tmp');
      fs.writeFileSync(outsidePath, 'x');
      const files = [makeFile({ path: outsidePath })];

      await expect(unlinkAll(files)).resolves.toBeUndefined();
      expect(fs.existsSync(outsidePath)).toBe(true);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});

describe('getFileTypeFromMime', () => {
  it('maps known mimetypes to short type names', () => {
    expect(getFileTypeFromMime('application/pdf')).toBe('pdf');
    expect(getFileTypeFromMime('text/csv')).toBe('csv');
    expect(getFileTypeFromMime('image/png')).toBe('image');
  });

  it('returns "unknown" for an unrecognized mimetype', () => {
    expect(getFileTypeFromMime('application/octet-stream')).toBe('unknown');
  });
});
