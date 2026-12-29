'use client';

import TextField from '@mui/material/TextField';
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { usePayeeLogoMutations } from '@/app/components/payees/usePayees';
import { Button } from '@/app/components/ui/button';
import { ModalShell } from '@/app/components/ui/modal-shell';
import { VendorIcon } from '@/app/components/VendorIcon';
import { useWebsiteIcons } from '@/app/hooks/useWebsiteIcons';
import { useIntlayer } from '@/app/i18n';
import { getApiErrorMessage, getApiErrorStatus } from '@/app/lib/api-error';
import type { Payee } from '@/app/lib/contracts';

const ACCEPT = 'image/jpeg,image/png,image/webp';
/** The same limit the API has, said before the upload instead of after it. */
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * A payee's own logo: an uploaded picture, or a website whose icon is shown
 * while there is no picture (when the server fetches website icons). Without either it keeps the mark found for its
 * name, or the first letter.
 */
export function PayeeLogoDialog({
  payee,
  vendorDomain,
  onClose,
}: {
  payee: Payee;
  vendorDomain?: string | null;
  onClose: () => void;
}): React.JSX.Element {
  const t = useIntlayer('payeeLogo');
  const tPayees = useIntlayer('payees');
  const { setWebsite, upload, remove } = usePayeeLogoMutations(payee.id);
  const websiteIcons = useWebsiteIcons();
  const [site, setSite] = useState(payee.website ?? '');
  const [pictureError, setPictureError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const busy = setWebsite.isPending || upload.isPending || remove.isPending;

  const refused = setWebsite.error;
  const siteError =
    refused &&
    (getApiErrorStatus(refused) === 400
      ? t.websiteInvalid.value
      : getApiErrorMessage(refused, tPayees.failed.value));

  const changePicture = (change: Promise<unknown>) => {
    setPictureError(null);
    change
      .then(() => toast.success(tPayees.saved.value))
      .catch((error: unknown) => setPictureError(getApiErrorMessage(error, tPayees.failed.value)));
  };

  const pick = (file: File | undefined) => {
    if (!file) {
      return;
    }
    if (!ACCEPT.split(',').includes(file.type) || file.size > MAX_BYTES) {
      setPictureError(t.pictureHint.value);
      return;
    }
    changePicture(upload.mutateAsync(file));
  };

  return (
    <ModalShell isOpen onClose={onClose} title={t.title} size="sm">
      <div className="seneca-payee-logo-form">
        <div className="seneca-payee-logo-form__picture">
          <VendorIcon vendorName={payee.name} vendorDomain={vendorDomain} logo={payee} size={56} />
          <div className="seneca-payee-logo-form__actions">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              {t.upload}
            </Button>
            {payee.logoUrl && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => changePicture(remove.mutateAsync())}
              >
                {t.removePicture}
              </Button>
            )}
          </div>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            hidden
            aria-label={t.upload.value}
            onChange={event => {
              pick(event.target.files?.[0]);
              // The same file can be picked again after an error.
              event.target.value = '';
            }}
          />
        </div>
        {pictureError ? (
          <p className="seneca-payee-logo-form__error" role="alert">
            {pictureError}
          </p>
        ) : (
          <p className="seneca-payee-logo-form__hint">{t.pictureHint}</p>
        )}

        <form
          onSubmit={event => {
            event.preventDefault();
            setWebsite.mutate(site.trim() || null, {
              onSuccess: () => {
                toast.success(tPayees.saved.value);
                onClose();
              },
            });
          }}
        >
          <div className="seneca-payee-logo-form__site">
            <TextField
              size="small"
              fullWidth
              label={t.website.value}
              value={site}
              error={Boolean(siteError)}
              helperText={siteError}
              onChange={event => {
                setSite(event.target.value);
                setWebsite.reset();
              }}
              slotProps={{
                htmlInput: { maxLength: 2000, inputMode: 'url', autoCapitalize: 'none' },
              }}
            />
            <Button type="submit" disabled={busy || site.trim() === (payee.website ?? '')}>
              {t.save}
            </Button>
          </div>
          {/* Said only once the server answered, never a guess either way. */}
          {websiteIcons !== null && (
            <p className="seneca-payee-logo-form__hint">
              {websiteIcons ? t.websiteHint : t.websiteHintOff}
            </p>
          )}
        </form>
      </div>
    </ModalShell>
  );
}
