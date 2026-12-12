import { describe, expect, it } from 'vitest';
import { clipForTelegram } from '../../../../src/modules/notifications/delivery-channels';

describe('clipForTelegram', () => {
  it('leaves a short text alone', () => {
    expect(clipForTelegram('short')).toBe('short');
  });

  it('keeps the result within 4096 characters and ends it with an ellipsis', () => {
    const clipped = clipForTelegram('a'.repeat(5000));
    expect(clipped.length).toBeLessThanOrEqual(4096);
    expect(clipped.endsWith('…')).toBe(true);
  });

  it('does not cut an emoji in half', () => {
    // The 4095th character is the first half of the emoji.
    const clipped = clipForTelegram(`${'a'.repeat(4094)}😀${'b'.repeat(10)}`);
    expect(() => encodeURIComponent(clipped)).not.toThrow();
    expect(clipped).toBe(`${'a'.repeat(4094)}…`);
  });
});
