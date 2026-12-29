import { scaleReceiptImage } from '@/modules/receipts/helpers/scale-receipt-image';

// sharp, watched: how many pictures are being scaled at the same moment.
const scaling = vi.hoisted(() => ({
  started: 0,
  now: 0,
  most: 0,
  failing: 0,
  finish: [] as Array<() => void>,
}));
vi.mock('sharp', () => {
  const pipeline = {
    rotate: () => pipeline,
    resize: () => pipeline,
    webp: () => pipeline,
    toBuffer: () => {
      scaling.started += 1;
      scaling.now += 1;
      scaling.most = Math.max(scaling.most, scaling.now);
      return new Promise<Buffer>((resolve, reject) =>
        scaling.finish.push(() => {
          scaling.now -= 1;
          if (scaling.failing > 0) {
            scaling.failing -= 1;
            reject(new Error('unreadable picture'));
          } else resolve(Buffer.from('webp'));
        }),
      );
    },
  };
  return { default: () => pipeline };
});

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const finishAll = async (until: () => boolean) => {
  while (!until()) {
    await tick();
    scaling.finish.shift()?.();
  }
  for (const finish of scaling.finish.splice(0)) finish();
};

describe('scaleReceiptImage, many at once', () => {
  beforeEach(() => {
    Object.assign(scaling, { started: 0, now: 0, most: 0, failing: 0, finish: [] });
  });

  it('scales two pictures at a time and the rest in turn', async () => {
    const all = Promise.all(Array.from({ length: 6 }, () => scaleReceiptImage(Buffer.from('photo'), 320)));
    await finishAll(() => scaling.started === 6);

    const scaled = await all;

    expect(scaled.every(result => result?.mimeType === 'image/webp')).toBe(true);
    expect(scaling.most).toBe(2);
  });

  it('keeps to two when a slot passes to one waiting and another arrives', async () => {
    const first = [1, 2, 3].map(() => scaleReceiptImage(Buffer.from('photo'), 320));
    await tick();
    scaling.finish.shift()?.(); // the first is done: its slot goes to the third
    await tick();
    const later = scaleReceiptImage(Buffer.from('photo'), 320);
    await tick();

    expect(scaling.now).toBe(2);
    await finishAll(() => scaling.started === 4);
    await Promise.all([...first, later]);
    expect(scaling.most).toBe(2);
  });

  it('gives the slot back when a picture cannot be read', async () => {
    scaling.failing = 2;
    const unreadable = [1, 2].map(() => scaleReceiptImage(Buffer.from('not a picture'), 320));
    await tick();
    for (const finish of scaling.finish.splice(0)) finish();
    expect(await Promise.all(unreadable)).toEqual([null, null]);

    const next = scaleReceiptImage(Buffer.from('photo'), 320);
    await tick();
    expect(scaling.started).toBe(3);
    scaling.finish.shift()?.();
    expect((await next)?.mimeType).toBe('image/webp');
  });

  it('reads an image given as a function only once its turn comes', async () => {
    const read = vi.fn(async () => Buffer.from('photo'));
    const all = Promise.all(Array.from({ length: 4 }, () => scaleReceiptImage(read, 320)));
    await tick();

    expect(read).toHaveBeenCalledTimes(2);
    await finishAll(() => scaling.started === 4);
    await all;
    expect(read).toHaveBeenCalledTimes(4);
  });
});
