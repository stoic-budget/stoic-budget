import { describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn(async () => ({ data: { enabled: true, account: null } })));
vi.mock('@/app/lib/api', () => ({ default: { get } }));

import { demoKnown } from './useDemoStatus';

describe('demoKnown on a first visit', () => {
  it('waits for the server before a write decides, and asks once', async () => {
    await expect(Promise.all([demoKnown(), demoKnown()])).resolves.toEqual([true, true]);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
