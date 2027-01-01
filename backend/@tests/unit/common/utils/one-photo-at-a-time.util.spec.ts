import { onePhotoAtATime } from '@/common/utils/one-photo-at-a-time.util';

/** A job that ends when told to, and says when it began. */
function job(name: string, began: string[]) {
  let end: (value: string) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const done = new Promise<string>((resolve, reject) => {
    end = resolve;
    fail = reject;
  });
  return {
    run: () => {
      began.push(name);
      return done;
    },
    end: () => end(name),
    fail: () => fail(new Error(name)),
  };
}

const turn = () => new Promise(resolve => setImmediate(resolve));

describe('onePhotoAtATime', () => {
  afterEach(() => vi.useRealTimers());

  it('runs one job at a time, in the order they came, past one that fails', async () => {
    const began: string[] = [];
    const [a, b, c] = ['a', 'b', 'c'].map(name => job(name, began));
    const first = onePhotoAtATime(a.run);
    const second = onePhotoAtATime(b.run);
    const third = onePhotoAtATime(c.run);

    await turn();
    expect(began).toEqual(['a']);
    a.end();
    expect(await first).toBe('a');
    await turn();
    expect(began).toEqual(['a', 'b']);
    b.fail();
    await expect(second).rejects.toThrow('b');
    await turn();
    expect(began).toEqual(['a', 'b', 'c']);
    c.end();
    expect(await third).toBe('c');
  });

  it('gives up on a job that never ends, so the next one gets its turn', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const began: string[] = [];
    const stuck = onePhotoAtATime(job('stuck', began).run);
    const refused = expect(stuck).rejects.toThrow('A photo took longer than 300 s');
    const next = job('next', began);
    const after = onePhotoAtATime(next.run);
    await turn();
    vi.advanceTimersByTime(300_000);

    await refused;
    next.end();
    expect(await after).toBe('next');
  });
});
