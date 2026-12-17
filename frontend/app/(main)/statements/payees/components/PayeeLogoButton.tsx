'use client';

import dynamic from 'next/dynamic';
import { Pencil } from '@/app/components/icons';
import { VendorIcon } from '@/app/components/VendorIcon';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';
import { useIntlayer } from '@/app/i18n';
import type { Payee } from '@/app/lib/contracts';

const PayeeLogoDialog = dynamic(() => import('./PayeeLogoDialog').then(m => m.PayeeLogoDialog), {
  ssr: false,
});

/** The payee's mark next to its name; pressing it, or Logo beside Rename, opens the payee's own logo. */
export function PayeeLogoButton({
  payee,
  vendorDomain,
  open,
  onOpenChange,
}: {
  payee: Payee;
  vendorDomain?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const t = useIntlayer('payeeLogo');
  return (
    <>
      <ReadOnlyHint>
        <button
          type="button"
          className="seneca-payee-logo"
          title={t.change.value}
          aria-label={t.change.value}
          onClick={() => onOpenChange(true)}
        >
          <VendorIcon vendorName={payee.name} vendorDomain={vendorDomain} logo={payee} size={44} />
          <span className="seneca-payee-logo__edit" aria-hidden="true">
            <Pencil size={12} />
          </span>
        </button>
      </ReadOnlyHint>
      {open && (
        <PayeeLogoDialog
          payee={payee}
          vendorDomain={vendorDomain}
          onClose={() => onOpenChange(false)}
        />
      )}
    </>
  );
}
