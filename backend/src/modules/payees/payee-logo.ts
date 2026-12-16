import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { EntityManager, Repository } from 'typeorm';
import { fileStillNamed, resolveUploadsDir } from '../../common/utils/uploads.util';
import type { PayeeLogo } from '../../contracts';
import type { Payee } from '../../entities/payee.entity';
import { isValidVendorDomain } from '../vendor-icons/vendor-domain.util';

export const PAYEE_LOGO_DIRECTORY = 'payee-logos';

/** A payee's own logo as the API answers it: the picture's path under /uploads, and the website. */
export const payeeLogoOf = (payee: Pick<Payee, 'logoFile' | 'website'>): PayeeLogo => ({
  logoUrl: payee.logoFile ? `/uploads/${PAYEE_LOGO_DIRECTORY}/${payee.logoFile}` : null,
  website: payee.website,
});

/** Where a logo is stored; basename strips any traversal a malformed stored value could carry. */
export const payeeLogoPath = (fileName: string): string =>
  path.join(resolveUploadsDir(), PAYEE_LOGO_DIRECTORY, path.basename(fileName));

/** Removes pictures no payee names any more. Call it once the change is committed. */
export async function deleteUnnamedLogos(
  payees: Repository<Payee>,
  files: ReadonlyArray<string | null>,
): Promise<void> {
  for (const file of files) {
    if (!file || (await fileStillNamed(payees, 'logoFile', file))) {
      continue;
    }
    // Already gone, or a read-only volume: an orphaned file is not worth an error.
    await fs.unlink(payeeLogoPath(file)).catch(() => undefined);
  }
}

/**
 * The bare domain of what someone typed or pasted as a website:
 * "https://www.example.org/about" is "example.org". Null when it is none.
 */
export function websiteDomain(typed: string): string | null {
  const text = typed.trim();
  try {
    // URL also turns a name in another alphabet into its ASCII form.
    const { hostname } = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const domain = hostname.replace(/^www\./, '');
    return isValidVendorDomain(domain) ? domain : null;
  } catch {
    return null;
  }
}

/**
 * Before payees are folded into `targetId`: a target with neither a picture nor
 * a website of its own takes them from one of the sources, one with a picture
 * first. A logo someone chose for the target stays.
 */
export async function keepLogoOfMerged(
  manager: EntityManager,
  workspaceId: string,
  targetId: string,
  sourceIds: string[],
): Promise<void> {
  await manager.query(
    `UPDATE payees target SET logo_file = source.logo_file, website = source.website
       FROM (SELECT logo_file, website FROM payees
              WHERE workspace_id = $2 AND id = ANY($3::uuid[])
                AND (logo_file IS NOT NULL OR website IS NOT NULL)
              ORDER BY (logo_file IS NULL), created_at, id
              LIMIT 1) source
      WHERE target.workspace_id = $2 AND target.id = $1
        AND target.logo_file IS NULL AND target.website IS NULL`,
    [targetId, workspaceId, sourceIds],
  );
}
