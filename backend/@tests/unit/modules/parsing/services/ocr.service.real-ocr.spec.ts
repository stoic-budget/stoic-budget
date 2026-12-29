import { OcrService } from '../../../../../src/modules/parsing/services/ocr.service';
import { blockText, phoneJpeg } from '../../../../helpers/oriented-image';

// Real tesseract with the English data kept in git (backend/tessdata).
describe('OcrService reading a sideways-stored phone photo', () => {
  it.each([true, false])('reads the word as the upright preview shows it (preprocess: %s)', async preprocess => {
    // A portrait photo stored landscape: Orientation=6 means "turn 90° clockwise to show".
    const photo = await phoneJpeg(blockText('TOTAL'), 6);

    const result = await new OcrService().extractTextFromImage(photo, {
      languages: ['eng'],
      preprocess,
    });

    expect(result.text).toContain('TOTAL');
  }, 60_000);
});
