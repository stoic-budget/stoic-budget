import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Marks the history entries this migration wrote, so `down` finds exactly them. */
const BACKFILL = 'RepairLatin1FileNames1796255000000';

/** The senders of receipts whose file came through an upload form. */
const UPLOAD_SENDERS = ['manual-upload', 'camera-scan'];

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * The name an upload meant, when `name` is its UTF-8 bytes read as latin1
 * ("CafÃ© receipt.pdf" -> "Café receipt.pdf"); otherwise null. Only a name made
 * wholly of latin1 characters, with at least one outside ASCII, whose bytes are
 * valid UTF-8 qualifies: "Café.pdf" itself is not ("é" followed by "." is not
 * UTF-8), nor is anything with a character past U+00FF (Cyrillic, emoji).
 */
function repairedLatin1Name(name: string | null | undefined): string | null {
  if (!name) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the latin1 range is the point
  if (!/[\u0080-ÿ]/.test(name) || /[^\u0000-ÿ]/.test(name)) return null;
  try {
    const decoded = strictUtf8.decode(Buffer.from(name, 'latin1'));
    return decoded !== name ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Upload forms stored a file name's UTF-8 bytes read as latin1 (#1799): what
 * was sent as "Café receipt.pdf" was kept as "CafÃ© receipt.pdf", so search
 * for "Café" missed it. Mends the document names (`statements.file_name`) and
 * uploaded receipts' file name (`metadata.attachments[0].filename`, and
 * `subject` while it is still that same name), each only where the rule in
 * `repairedLatin1Name` says the stored text is such a reading. Every change is
 * written to the history (`audit_events`, `meta.backfill`), and `down` puts back
 * the old text where the value is still what this wrote.
 */
export class RepairLatin1FileNames1796255000000 implements MigrationInterface {
  name = BACKFILL;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.repairStatements(queryRunner);
    await this.repairReceipts(queryRunner);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
      UPDATE statements s
         SET file_name = e.diff -> 'before' ->> 'fileName'
        FROM audit_events e
       WHERE e.meta ->> 'backfill' = $1
         AND e.entity_type = 'statement'
         AND s.id = e.entity_id
         AND s.workspace_id = e.workspace_id
         AND s.file_name = e.diff -> 'after' ->> 'fileName'
      `,
      [BACKFILL],
    );
    await queryRunner.query(
      `
      UPDATE receipts r
         SET metadata = jsonb_set(r.metadata, '{attachments,0,filename}',
                                  to_jsonb(e.diff -> 'before' ->> 'fileName'))
        FROM audit_events e
       WHERE e.meta ->> 'backfill' = $1
         AND e.entity_type = 'receipt'
         AND r.id = e.entity_id
         AND r.workspace_id = e.workspace_id
         AND r.metadata #>> '{attachments,0,filename}' = e.diff -> 'after' ->> 'fileName'
      `,
      [BACKFILL],
    );
    await queryRunner.query(
      `
      UPDATE receipts r
         SET subject = e.diff -> 'before' ->> 'subject'
        FROM audit_events e
       WHERE e.meta ->> 'backfill' = $1
         AND e.entity_type = 'receipt'
         AND e.diff -> 'after' ? 'subject'
         AND r.id = e.entity_id
         AND r.workspace_id = e.workspace_id
         AND r.subject = e.diff -> 'after' ->> 'subject'
      `,
      [BACKFILL],
    );
    await queryRunner.query(`DELETE FROM audit_events WHERE meta ->> 'backfill' = $1`, [BACKFILL]);
  }

  private async repairStatements(queryRunner: QueryRunner): Promise<void> {
    // Narrowed in SQL to names with a character outside ASCII; the rule runs here.
    const rows: Array<{ id: string; workspace_id: string; file_name: string }> =
      await queryRunner.query(
        `SELECT id, workspace_id, file_name FROM statements WHERE file_name ~ '[^\\x01-\\x7f]'`,
      );
    for (const row of rows) {
      const repaired = repairedLatin1Name(row.file_name);
      if (!repaired) continue;
      const updated = await queryRunner.query(
        `UPDATE statements SET file_name = $3
          WHERE id = $1 AND workspace_id = $2 AND file_name = $4
          RETURNING id`,
        [row.id, row.workspace_id, repaired, row.file_name],
      );
      if (rowCount(updated) === 0) continue;
      await this.log(queryRunner, row.workspace_id, 'statement', row.id, {
        before: { fileName: row.file_name },
        after: { fileName: repaired },
      });
    }
  }

  private async repairReceipts(queryRunner: QueryRunner): Promise<void> {
    const rows: Array<{
      id: string;
      workspace_id: string;
      subject: string | null;
      file_name: string;
    }> = await queryRunner.query(
      `SELECT id, workspace_id, subject, metadata #>> '{attachments,0,filename}' AS file_name
         FROM receipts
        WHERE sender = ANY($1)
          AND metadata #>> '{attachments,0,filename}' ~ '[^\\x01-\\x7f]'`,
      [UPLOAD_SENDERS],
    );
    for (const row of rows) {
      const repaired = repairedLatin1Name(row.file_name);
      if (!repaired) continue;
      // The subject starts as the file's name; one the user has since changed stays theirs.
      const subjectToo = row.subject === row.file_name;
      const updated = await queryRunner.query(
        `UPDATE receipts
            SET metadata = jsonb_set(metadata, '{attachments,0,filename}', to_jsonb($3::text)),
                subject = CASE WHEN $5::boolean THEN $3 ELSE subject END
          WHERE id = $1 AND workspace_id = $2
            AND metadata #>> '{attachments,0,filename}' = $4
          RETURNING id`,
        [row.id, row.workspace_id, repaired, row.file_name, subjectToo],
      );
      if (rowCount(updated) === 0) continue;
      await this.log(queryRunner, row.workspace_id, 'receipt', row.id, {
        before: { fileName: row.file_name, ...(subjectToo ? { subject: row.subject } : {}) },
        after: { fileName: repaired, ...(subjectToo ? { subject: repaired } : {}) },
      });
    }
  }

  private async log(
    queryRunner: QueryRunner,
    workspaceId: string,
    entityType: 'statement' | 'receipt',
    entityId: string,
    diff: { before: Record<string, unknown>; after: Record<string, unknown> },
  ): Promise<void> {
    await queryRunner.query(
      `INSERT INTO audit_events
         (workspace_id, actor_type, actor_id, actor_label, entity_type, entity_id, action, diff, meta, is_undoable)
       VALUES ($1, 'system', NULL, 'System', $2, $3, 'update', $4::jsonb, $5::jsonb, false)`,
      [
        workspaceId,
        entityType,
        entityId,
        JSON.stringify(diff),
        JSON.stringify({ updatedFields: Object.keys(diff.after), backfill: BACKFILL }),
      ],
    );
  }
}

/** UPDATE … RETURNING answers [rows, count] through TypeORM's Postgres driver. */
function rowCount(result: unknown): number {
  if (Array.isArray(result) && Array.isArray(result[0])) return result[0].length;
  return Array.isArray(result) ? result.length : 0;
}
