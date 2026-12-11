/**
 * Puts `text` on the clipboard, with `onCopied` run when it got there. A plain
 * http instance is not a secure context and has no `navigator.clipboard`, so
 * the old selection copy stands in for it.
 */
export async function copyText(text: string, onCopied?: () => void): Promise<boolean> {
  let copied = false;
  if (navigator.clipboard) {
    copied = await navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    );
  }
  // No await on the way here without a clipboard: the click still counts as one.
  copied ||= copySelection(text);
  if (copied) onCopied?.();
  return copied;
}

function copySelection(text: string): boolean {
  const focused = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  // Beside the button: a dialog's focus trap takes the focus back from anywhere outside it.
  (focused?.parentElement ?? document.body).appendChild(field);
  field.focus();
  field.select();
  // Missing in some environments, and it throws in others when copying is blocked.
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  field.remove();
  focused?.focus();
  return copied;
}
