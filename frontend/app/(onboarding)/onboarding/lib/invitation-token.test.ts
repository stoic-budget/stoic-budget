import { describe, expect, it } from 'vitest';
import { invitationTokenFrom } from './invitation-token';

const TOKEN = '0b9d6f2e-3c1a-4e7b-9a52-6d8f1c4e7a30';

describe('invitationTokenFrom', () => {
  it('reads the token out of a full link, with spaces around it', () => {
    expect(invitationTokenFrom(`  https://budget.example.com/invite/${TOKEN}?x=1 `)).toBe(TOKEN);
  });

  it('accepts the token alone', () => {
    expect(invitationTokenFrom(TOKEN.toUpperCase())).toBe(TOKEN);
  });

  it('refuses text with no token', () => {
    expect(invitationTokenFrom('https://budget.example.com/invite/abc')).toBeNull();
    expect(invitationTokenFrom('')).toBeNull();
  });
});
