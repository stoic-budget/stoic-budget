let queue: Promise<unknown> = Promise.resolve();

// Longer than any job takes: the processes the jobs start are stopped earlier, but nothing stops
// a stuck Tesseract by itself, and everyone behind it would wait for good.
const TURN_MS = 300_000;

/**
 * Runs the jobs that hold a whole photo in memory one after another, in the order they were asked
 * for: reading a receipt (either reader) and turning a HEIC photo into a JPEG. Each needs up to
 * about 600 MB, so two at once can take a server with 1 GB down (#2088). A job that outlasts its
 * turn fails, and the next one starts.
 */
export function onePhotoAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(() => withinTurn(job()));
  queue = run.catch(() => undefined);
  return run;
}

async function withinTurn<T>(job: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const over = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`A photo took longer than ${TURN_MS / 1000} s`)),
      TURN_MS,
    );
  });
  try {
    return await Promise.race([job, over]);
  } finally {
    clearTimeout(timer);
  }
}
