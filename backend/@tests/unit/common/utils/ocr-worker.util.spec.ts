import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWorker } from 'tesseract.js';
import { createOcrWorker, ocrLangDir } from '@/common/utils/ocr-worker.util';
import { OcrService } from '@/modules/parsing/services/ocr.service';
import { OCR_LANGUAGES } from '../../../../scripts/fetch-ocr-data.mjs';

vi.mock('tesseract.js', () => ({
  createWorker: vi.fn().mockResolvedValue({}),
  OEM: { LSTM_ONLY: 1 },
}));

describe('ocrLangDir', () => {
  it('is the folder OCR_LANG_PATH names', () => {
    expect(ocrLangDir({ OCR_LANG_PATH: '/opt/tessdata' })).toBe('/opt/tessdata');
  });

  it('is tessdata in the working directory when OCR_LANG_PATH is unset or blank', () => {
    const local = path.resolve(process.cwd(), 'tessdata');
    expect(ocrLangDir({})).toBe(local);
    expect(ocrLangDir({ OCR_LANG_PATH: '  ' })).toBe(local);
  });

  it('resolves a relative OCR_LANG_PATH against the working directory', () => {
    expect(ocrLangDir({ OCR_LANG_PATH: 'data/ocr' })).toBe(path.resolve(process.cwd(), 'data/ocr'));
  });
});

describe('createOcrWorker', () => {
  const original = process.env.OCR_LANG_PATH;
  let dir: string;

  beforeEach(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-worker-')), 'tessdata');
    process.env.OCR_LANG_PATH = dir;
    vi.mocked(createWorker).mockClear();
  });

  afterEach(() => {
    if (original === undefined) {
      delete process.env.OCR_LANG_PATH;
    } else {
      process.env.OCR_LANG_PATH = original;
    }
  });

  const ship = (...langs: string[]) => {
    fs.mkdirSync(dir, { recursive: true });
    for (const lang of langs) {
      fs.writeFileSync(path.join(dir, `${lang}.traineddata`), '');
    }
  };

  it('reads the language data from OCR_LANG_PATH on disk with the LSTM engine, never from the CDN', async () => {
    ship('eng', 'rus');
    await createOcrWorker('eng+rus');
    // The options go third: in second place they would select another engine and data set.
    expect(createWorker).toHaveBeenCalledWith(
      'eng+rus',
      1,
      expect.objectContaining({ langPath: dir, cacheMethod: 'none', gzip: false }),
    );
  });

  it('leaves out a language whose file is missing instead of downloading it', async () => {
    ship('eng');
    await createOcrWorker('rus+eng');
    expect(createWorker).toHaveBeenCalledWith('eng', 1, expect.anything());
  });

  it('reads English when none of the requested languages is there', async () => {
    ship('eng');
    await createOcrWorker('jpn');
    expect(createWorker).toHaveBeenCalledWith('eng', 1, expect.anything());
  });

  it('fails before starting a worker when not even English is there', async () => {
    ship();
    await expect(createOcrWorker('jpn')).rejects.toThrow(`OCR has no language data: jpn and eng are not in ${dir}`);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('rejects when tesseract.js reports a failed load, instead of ending the process or hanging', async () => {
    ship('rus');
    // tesseract.js 7 reports a failed language load to errorHandler and never settles createWorker.
    vi.mocked(createWorker).mockImplementationOnce((_langs, _oem, options) => {
      options?.errorHandler?.('Error: ENOENT');
      return new Promise(() => undefined);
    });
    await expect(createOcrWorker('rus')).rejects.toThrow('OCR could not load rus: Error: ENOENT');
  });
});

describe('fetch-ocr-data', () => {
  it('ships every language OcrService can ask for, and nothing it cannot', () => {
    const supported = OcrService['SUPPORTED_LANGUAGES'].map(language => language.code).sort();
    expect(Object.keys(OCR_LANGUAGES).sort()).toEqual(supported);
  });

  it('pins each file by a SHA-256', () => {
    for (const sha256 of Object.values(OCR_LANGUAGES)) {
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
