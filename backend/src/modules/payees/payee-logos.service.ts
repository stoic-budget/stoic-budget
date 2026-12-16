import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { fileStillNamed, resolveUploadsDir } from '../../common/utils/uploads.util';
import type { PayeeLogo } from '../../contracts';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Payee } from '../../entities/payee.entity';
import { AuditService } from '../audit/audit.service';
import { PAYEE_LOGO_DIRECTORY, payeeLogoOf, websiteDomain } from './payee-logo';

/** What may be uploaded. Never SVG: the stored file is served from our own origin. */
export const PAYEE_LOGO_MIME_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
export const PAYEE_LOGO_MAX_BYTES = 5 * 1024 * 1024;
const DECODED_FORMATS: readonly string[] = ['jpeg', 'png', 'webp'];
/** The largest mark on a page is 44 px; this keeps it sharp on a dense screen. */
const STORED_SIZE = 128;
/** A small file can unpack into a huge picture. */
const MAX_PIXELS = 50_000_000;

type Upload = { buffer: Buffer; mimetype: string };

/**
 * A payee's own logo: an uploaded picture, or a website whose icon is shown.
 * The picture is redrawn small as WebP, which drops whatever else the file
 * carried (a photo's place), and served as a static file under an unguessable
 * name, like item pictures.
 */
@Injectable()
export class PayeeLogosService {
  constructor(
    @InjectRepository(Payee)
    private readonly payees: Repository<Payee>,
    private readonly auditService: AuditService,
  ) {}

  async setWebsite(
    workspaceId: string,
    userId: string,
    payeeId: string,
    typed: string | null,
  ): Promise<PayeeLogo> {
    const website = typed?.trim() ? websiteDomain(typed) : null;
    if (typed?.trim() && !website) {
      throw new BadRequestException(appError('VENDOR_ICON_DOMAIN_INVALID'));
    }
    const payee = await this.find(workspaceId, payeeId);
    await this.payees.update({ id: payee.id, workspaceId }, { website });
    await this.audit(workspaceId, userId, payee.id, { website });
    return payeeLogoOf({ logoFile: payee.logoFile, website });
  }

  async setPicture(
    workspaceId: string,
    userId: string,
    payeeId: string,
    upload: Upload,
  ): Promise<PayeeLogo> {
    const payee = await this.find(workspaceId, payeeId);
    const picture = await redraw(upload);
    const logoFile = `${randomUUID()}.webp`;
    await fs.mkdir(this.directory(), { recursive: true });
    await fs.writeFile(this.filePath(logoFile), picture);
    await this.payees.update({ id: payee.id, workspaceId }, { logoFile });
    await this.audit(workspaceId, userId, payee.id, { logo: 'uploaded' });
    // Only once the row points at the new file.
    await this.deleteUnnamed([payee.logoFile]);
    return payeeLogoOf({ logoFile, website: payee.website });
  }

  async removePicture(workspaceId: string, userId: string, payeeId: string): Promise<PayeeLogo> {
    const payee = await this.find(workspaceId, payeeId);
    if (payee.logoFile) {
      await this.payees.update({ id: payee.id, workspaceId }, { logoFile: null });
      await this.audit(workspaceId, userId, payee.id, { logo: 'removed' });
      await this.deleteUnnamed([payee.logoFile]);
    }
    return payeeLogoOf({ logoFile: null, website: payee.website });
  }

  /** The pictures of these payees, to remove after a merge those it did not keep. */
  async filesOf(workspaceId: string, payeeIds: readonly string[]): Promise<Array<string | null>> {
    const rows = await this.payees.find({
      where: { workspaceId, id: In([...payeeIds]) },
      select: { id: true, logoFile: true },
    });
    return rows.map(row => row.logoFile);
  }

  /** Removes pictures no payee names any more. */
  async deleteUnnamed(files: ReadonlyArray<string | null>): Promise<void> {
    for (const file of files) {
      if (!file || (await fileStillNamed(this.payees, 'logoFile', file))) {
        continue;
      }
      // Already gone, or a read-only volume: an orphaned file is not worth an error.
      await fs.unlink(this.filePath(file)).catch(() => undefined);
    }
  }

  private async find(workspaceId: string, id: string): Promise<Payee> {
    const payee = await this.payees.findOne({ where: { id, workspaceId } });
    if (!payee) {
      throw new NotFoundException(appError('PAYEE_NOT_FOUND'));
    }
    return payee;
  }

  private async audit(
    workspaceId: string,
    userId: string,
    payeeId: string,
    meta: Record<string, unknown>,
  ): Promise<void> {
    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.PAYEE,
      entityId: payeeId,
      action: AuditAction.UPDATE,
      meta,
    });
  }

  private directory(): string {
    return path.join(resolveUploadsDir(), PAYEE_LOGO_DIRECTORY);
  }

  /** basename strips any traversal a malformed stored value could carry. */
  private filePath(fileName: string): string {
    return path.join(this.directory(), path.basename(fileName));
  }
}

/** The picture as a small WebP; the bytes decide what it is, not the declared type. */
async function redraw({ buffer, mimetype }: Upload): Promise<Buffer> {
  // sharp is a CommonJS function export: the import hands back the function
  // itself or a namespace around it, depending on esModuleInterop.
  type SharpFactory = typeof import('sharp');
  const imported = (await import('sharp')) as unknown as SharpFactory | { default: SharpFactory };
  const sharp = typeof imported === 'function' ? imported : imported.default;
  try {
    const image = sharp(buffer, { limitInputPixels: MAX_PIXELS });
    const { format } = await image.metadata();
    if (!(format && DECODED_FORMATS.includes(format))) {
      throw new Error(`unexpected format: ${format}`);
    }
    return await image
      .rotate()
      .resize({ width: STORED_SIZE, height: STORED_SIZE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer();
  } catch {
    throw new BadRequestException(appError('FILE_SIGNATURE_MISMATCH', { mimetype }));
  }
}
