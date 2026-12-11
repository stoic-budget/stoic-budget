// @vitest-environment jsdom
/** Plain-http instances are not a secure context: no `navigator.clipboard`, no `randomUUID`. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopyButton } from '../plugins/mcp-server/CopyButton';

const toast = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ copy: { value: 'Copy' }, copied: { value: 'Copied' } }),
}));

describe('copying without a clipboard API', () => {
  const copied: string[] = [];

  beforeEach(() => {
    copied.length = 0;
    toast.success.mockClear();
    vi.stubGlobal('navigator', {});
    document.execCommand = vi.fn(() => {
      copied.push((document.activeElement as HTMLTextAreaElement).value);
      return true;
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('still copies, and says so', async () => {
    render(<CopyButton text="key-123" />);

    fireEvent.click(screen.getByTitle('Copy'));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Copied'));
    expect(copied).toEqual(['key-123']);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('says nothing when the browser refuses', async () => {
    document.execCommand = vi.fn(() => false);
    render(<CopyButton text="key-123" />);

    fireEvent.click(screen.getByTitle('Copy'));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    'plugins/mcp-server/McpServerDrawer.tsx',
    'plugins/mcp-server/CopyButton.tsx',
    'plugins/webhooks/WebhooksDrawer.tsx',
    'plugins/ai-assistant/AiAssistantDrawer.tsx',
    'components/ShareDialog.tsx',
    'storage/[id]/page.tsx',
    '(main)/subscriptions/components/SubscriptionFormDrawer.tsx',
  ])('%s calls nothing that is missing on plain http', file => {
    const source = readFileSync(join(__dirname, '..', file), 'utf8');

    expect(source).not.toMatch(/navigator\.clipboard|crypto\.randomUUID/);
  });
});
