import { scaleReceiptImage } from '@/modules/receipts/helpers/scale-receipt-image';

// sharp, watched: how many pictures are being scaled at the same moment.
const scaling = vi.hoisted(() => ({ started: 0, now: 0, most: 0, finish: [] as Array<() => void> }));
vi.mock('sharp', () => {
  const pipeline = {
    rotate: () => pipeline,
    resize: () => pipeline,
    webp: () => pipeline,
    toBuffer: () => {
      scaling.started += 1;
      scaling.now += 1;
      scaling.most = Math.max(scaling.most, scaling.now);
      return new Promise<Buffer>(resolve =>
        scaling.finish.push(() => {
          scaling.now -= 1;
          resolve(Buffer.from('webp'));
        }),
      );
    },
  };
  return { default: () => pipeline };
});

describe('scaleReceiptImage, many at once', () => {
  it('scales two pictures at a time and the rest in turn', async () => {
    const all = Promise.all(Array.from({ length: 6 }, () => scaleReceiptImage(Buffer.from('photo'), 320)));
    // Finish one at a time until every picture has started.
    while (scaling.started < 6) {
      await new Promise(resolve => setTimeout(resolve, 5));
      scaling.finish.shift()?.();
    }
    for (const finish of scaling.finish.splice(0)) finish();

    const scaled = await all;

    expect(scaled.every(result => result?.mimeType === 'image/webp')).toBe(true);
    expect(scaling.most).toBe(2);
  });
});
