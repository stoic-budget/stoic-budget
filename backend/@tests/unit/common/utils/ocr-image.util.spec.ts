import sharp from 'sharp';
import { prepareImageForOcr } from '../../../../src/common/utils/ocr-image.util';
import { cornerBrightness, cornerMarkedImage, phoneJpeg } from '../../../helpers/oriented-image';

const upright = cornerMarkedImage();

describe('prepareImageForOcr', () => {
  describe.each([true, false])('enhance: %s', enhance => {
    it.each([1, 2, 3, 4, 5, 6, 7, 8])(
      'turns a photo tagged Orientation=%i upright, as the preview shows it',
      async orientation => {
        const photo = await phoneJpeg(upright, orientation);
        expect((await sharp(photo).metadata()).orientation).toBe(orientation);

        const prepared = await prepareImageForOcr(photo, { enhance });

        const meta = await sharp(prepared).metadata();
        expect([meta.width, meta.height]).toEqual([upright.width, upright.height]);
        // The tag is gone, so nothing downstream turns the picture a second time.
        expect(meta.orientation ?? 1).toBe(1);
        const corners = await cornerBrightness(prepared);
        expect(corners.topLeft).toBeLessThan(80);
        expect(corners.topRight).toBeGreaterThan(175);
        expect(corners.bottomLeft).toBeGreaterThan(175);
        expect(corners.bottomRight).toBeGreaterThan(175);
      },
    );
  });

  it('hands back the original bytes when they are not an image sharp can read', async () => {
    const notAnImage = Buffer.from('not an image');

    expect(await prepareImageForOcr(notAnImage, { enhance: true })).toBe(notAnImage);
  });
});
