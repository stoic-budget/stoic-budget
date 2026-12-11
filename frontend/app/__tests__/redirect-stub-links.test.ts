/** Links go to the page itself, not to the stub that redirects to it. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('links to pages that moved', () => {
  it.each([
    ['components/notifications/NotificationsPanel.tsx', '/settings/notifications'],
    ['invite/[token]/page.tsx', '/settings/workspace'],
  ])('%s does not send people through %s', (file, stub) => {
    const source = readFileSync(join(__dirname, '..', file), 'utf8');

    expect(source).not.toMatch(new RegExp(`['"\`]${stub}['"\`]`));
  });
});
