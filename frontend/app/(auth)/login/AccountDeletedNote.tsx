'use client';

import { useSearchParams } from 'next/navigation';
import { Alert } from '@/app/components/ui/alert';
import { useIntlayer } from '@/app/i18n';

/** After a self-service account deletion the app lands here: say what happened (#1783). */
export function AccountDeletedNote() {
  const searchParams = useSearchParams();
  const t = useIntlayer('loginPage');
  if (searchParams.get('account') !== 'deleted') {
    return null;
  }
  return <Alert variant="success">{t.accountDeleted}</Alert>;
}
