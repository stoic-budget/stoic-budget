import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('the server process runs in UTC', () => {
  const machine = process.env.TZ;

  afterEach(() => {
    process.env.TZ = machine;
  });

  it('keeps the day of a UTC-midnight date on a machine west of UTC', async () => {
    process.env.TZ = 'Pacific/Pago_Pago';
    expect(new Date('2026-03-01').getDate()).toBe(28);

    await import('../../../src/common/utils/utc-process');

    expect(new Date('2026-03-01').getDate()).toBe(1);
  });

  it.each([
    ['src/main.ts', './common/utils/utc-process'],
    ['src/data-source.ts', './common/utils/utc-process'],
    ['scripts/seed-public-demo.ts', '../src/common/utils/utc-process'],
  ])('%s sets it before anything else is loaded', (file, module) => {
    const source = readFileSync(path.join(process.cwd(), file), 'utf8');

    expect(source.split('\n').find(line => line.startsWith('import '))).toBe(`import '${module}';`);
  });
});

describe('withUtcSession', () => {
  it('puts the UTC flag after the options the URL already carries', async () => {
    const { withUtcSession } = await import('../../../src/common/utils/utc-process');
    const url = new URL(
      withUtcSession(`postgresql://u:p@host:5432/db?options=${encodeURIComponent('-c timezone=Asia/Tokyo')}`),
    );
    expect(url.searchParams.get('options')).toBe('-c timezone=Asia/Tokyo -c timezone=UTC');
    expect(new URL(withUtcSession('postgresql://u:p@host/db')).searchParams.get('options')).toBe(
      '-c timezone=UTC',
    );
  });

  it('leaves a text that is not a URL as it was', async () => {
    const { withUtcSession } = await import('../../../src/common/utils/utc-process');
    expect(withUtcSession('not a url')).toBe('not a url');
  });
});
