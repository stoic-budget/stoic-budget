'use client';

import MuiButton from '@mui/material/Button';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '@/app/hooks/useAuth';
import { useIntlayer } from '@/app/i18n';
import {
  looksLikeBankSms,
  OPEN_SMS_PASTE_EVENT,
  type OpenSmsPasteDetail,
  openSmsPaste,
} from '@/app/lib/sms-paste';

const SmsPasteDialog = dynamic(
  () => import('./SmsPasteDialog').then(module => module.SmsPasteDialog),
  { ssr: false },
);

/** Pages where a bank message pasted outside any field is offered as rows. */
const LISTENING = ['/statements', '/review'];

function typingIntoField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * Mounted once in the root layout. Opens the bank message dialog on
 * `openSmsPaste()` (the mobile "+", the command palette) or `?pasteSms=1`, and
 * on the transaction pages offers a pasted bank message as a row.
 */
export function SmsPasteHost(): React.JSX.Element | null {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const t = useIntlayer('smsPaste');
  const offer = t.pasteOffer.value;
  const offerAction = t.pasteOfferAction.value;
  // `key` mounts the dialog afresh for every opening.
  const [opened, setOpened] = useState<{ text: string; key: number } | null>(null);

  useEffect(() => {
    const open = (event: Event) => {
      const text = (event as CustomEvent<OpenSmsPasteDetail>).detail?.text ?? '';
      // An open dialog stays: a second opening would drop the answer and its Undo.
      setOpened(current => current ?? { text, key: Date.now() });
    };
    window.addEventListener(OPEN_SMS_PASTE_EVENT, open);
    return () => window.removeEventListener(OPEN_SMS_PASTE_EVENT, open);
  }, []);

  // Read off the address on arrival (a shortcut, a link): not useSearchParams, which would
  // hold the whole layout back from static rendering.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!pathname || params.get('pasteSms') !== '1') {
      return;
    }
    setOpened({ text: '', key: Date.now() });
    params.delete('pasteSms');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }, [pathname, router]);

  const listening = Boolean(user) && LISTENING.some(prefix => pathname?.startsWith(prefix));
  useEffect(() => {
    if (!listening || opened) {
      return undefined;
    }
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (typingIntoField(event.target) || !looksLikeBankSms(text)) {
        return;
      }
      toast(
        current => (
          <span>
            {offer}{' '}
            <MuiButton
              variant="text"
              size="small"
              sx={{ color: 'var(--primary-text)', fontWeight: 500, minWidth: 0, p: 0.5 }}
              onClick={() => {
                toast.dismiss(current.id);
                openSmsPaste(text);
              }}
            >
              {offerAction}
            </MuiButton>
          </span>
        ),
        // Long enough to reach by keyboard; hovering keeps it.
        { id: 'sms-paste-offer', duration: 20_000 },
      );
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [listening, opened, offer, offerAction]);

  if (!(user && opened)) {
    return null;
  }
  return (
    <SmsPasteDialog
      key={opened.key}
      open
      initialText={opened.text}
      onClose={() => setOpened(null)}
    />
  );
}
