import sharp from 'sharp';
import { OcrService } from '../../../../../src/modules/parsing/services/ocr.service';
import { cornerBrightness, cornerMarkedImage, phoneJpeg } from '../../../../helpers/oriented-image';

// Only the OCR engine is replaced: it records the picture it is given. sharp stays real.
const recognized: Buffer[] = [];
vi.mock('tesseract.js', () => ({
  createWorker: vi.fn().mockImplementation(async () => ({
    recognize: vi.fn().mockImplementation(async (image: Buffer) => {
      recognized.push(image);
      return { data: { text: 'TOTAL', confidence: 90 } };
    }),
    terminate: vi.fn().mockResolvedValue(undefined),
  })),
  OEM: { LSTM_ONLY: 1 },
}));

const upright = cornerMarkedImage();

describe('OcrService and the EXIF orientation of a phone photo', () => {
  beforeEach(() => {
    recognized.length = 0;
  });

  describe.each([true, false])('preprocess: %s', preprocess => {
    it.each([3, 6, 8])(
      'gives OCR the Orientation=%i photo upright and without the tag',
      async orientation => {
        const photo = await phoneJpeg(upright, orientation);

        await new OcrService().extractTextFromImage(photo, { preprocess, languages: ['eng'] });

        expect(recognized).toHaveLength(1);
        const meta = await sharp(recognized[0]).metadata();
        expect([meta.width, meta.height]).toEqual([upright.width, upright.height]);
        expect(meta.orientation ?? 1).toBe(1);
        const corners = await cornerBrightness(recognized[0]);
        expect(corners.topLeft).toBeLessThan(80);
        expect(corners.bottomRight).toBeGreaterThan(175);
      },
    );
  });
});
