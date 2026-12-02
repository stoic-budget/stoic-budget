/* eslint-disable no-console */
import { AppDataSource } from '../src/data-source';
import {
  type BackfillCounts,
  backfillInvoiceVat,
  recordBackfillRun,
} from '../src/modules/payables/invoice-vat-backfill';

const HELP_TEXT = `
Usage: npm run backfill:invoice-vat -- [--dry-run] [--workspace=<id>]
       node dist/scripts/backfill-invoice-vat.js [--dry-run] [--workspace=<id>]   (production image)

Recomputes the VAT figures of invoice-payment rows paid before the VAT of an
invoice was taken rate by rate (#1127, #1202). Take a database backup first.
Do not file a VAT return while it runs: a filing at the same moment can keep
the old figure of a row this command is rewriting.

A row is rewritten only when its rate or amounts differ from what its invoices say.
Rows that are tax-locked (in a filed return), picked by hand, in another
currency than their invoices, or not only invoices' money are left as they are.
Output is counts per workspace; nothing about any single row is printed.

Options:
  --dry-run          Count what would change, write nothing
  --workspace=<id>   Only this workspace
  --help             Show this help
`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const line = (id: string, c: BackfillCounts) =>
  `workspace ${id}: examined ${c.examined}, changed ${c.changed}, unchanged ${c.unchanged}, ` +
  `skipped locked ${c.skippedLocked}, manual ${c.skippedManual}, ` +
  `foreign currency ${c.skippedForeignCurrency}, not invoices ${c.skippedNotInvoices}, failed ${c.failed}`;

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  if (args.has('--help') || args.has('-h')) {
    console.log(HELP_TEXT.trim());
    return;
  }
  const unknown = argv.filter(
    arg => !['--dry-run', '--dryrun', '--help', '-h'].includes(arg) && !arg.startsWith('--workspace='),
  );
  if (unknown.length > 0) {
    console.error(`Unknown option: ${unknown.join(' ')}. Nothing was read or written. See --help.`);
    process.exitCode = 1;
    return;
  }
  const workspaceId = argv.find(arg => arg.startsWith('--workspace='))?.slice('--workspace='.length);
  if (workspaceId !== undefined && !UUID.test(workspaceId)) {
    console.error('--workspace needs a workspace id (a UUID).');
    process.exitCode = 1;
    return;
  }
  const dryRun = args.has('--dry-run') || args.has('--dryrun');
  try {
    await AppDataSource.initialize();
    console.log(dryRun ? 'Dry run: nothing is written.' : 'Recomputing invoice-payment VAT...');
    const result = await backfillInvoiceVat(AppDataSource, {
      dryRun,
      workspaceId,
      onFailure: (workspace, id, reason) =>
        console.error(`workspace ${workspace}: row ${id} failed (${reason}); left as it was`),
      onWorkspace: (id, counts) => console.log(line(id, counts)),
    });
    const changed = Object.values(result).reduce((sum, counts) => sum + counts.changed, 0);
    const failed = Object.values(result).reduce((sum, counts) => sum + counts.failed, 0);
    if (dryRun) {
      console.log(`Dry run: ${changed} rows would change.`);
    } else {
      await recordBackfillRun(AppDataSource, result);
      console.log(`Done: ${changed} rows changed. One audit event written.`);
    }
    if (failed > 0) {
      console.error(`${failed} rows failed and were left as they were. Running it again is safe.`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('Backfill failed:', error instanceof Error ? error.name : 'Error');
    process.exitCode = 1;
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  }
}

main();
