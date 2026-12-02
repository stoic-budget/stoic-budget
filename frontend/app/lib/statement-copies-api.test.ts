import { beforeEach, describe, expect, it, vi } from 'vitest';
import { copiesElsewhere } from '@/app/lib/statement-copies-api';
import { apiResponse } from '@/app/test/api-response';

const get = vi.fn();
let offline = false;
vi.mock('@/app/lib/api', () => ({
  default: {
    get: async (...args: unknown[]) => {
      if (offline) throw new Error('offline');
      return get(...args);
    },
  },
}));

describe('copiesElsewhere', () => {
  beforeEach(() => {
    get.mockReset();
    offline = false;
  });

  it('asks once, naming the rest of the selection, whose copies go to the trash too', async () => {
    get.mockResolvedValue(apiResponse({ copies: 3 }));

    expect(await copiesElsewhere(['january', 'february'])).toBe(3);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/statements/january/copies', {
      params: { with: 'february' },
    });
  });

  it('counts none when the count cannot be read: the question must not stop the delete', async () => {
    offline = true;

    expect(await copiesElsewhere(['january'])).toBe(0);
  });

  it('asks nothing for an empty selection', async () => {
    expect(await copiesElsewhere([])).toBe(0);
    expect(get).not.toHaveBeenCalled();
  });
});
