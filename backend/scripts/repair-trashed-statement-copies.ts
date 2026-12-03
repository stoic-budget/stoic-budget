/* eslint-disable no-console */
import { AppDataSource } from '../src/data-source';
import {
  recordRepairRun,
  type RepairCounts,
  repairTrashedCopies,
} from '../src/modules/statements/trashed-copies-repair';

const HELP_TEXT = `
Usage: npm run repair:trashed-copies -- [--dry-run] [--workspace=<id>]
       node dist/scripts/repair-trashed-statement-copies.js [--dry-run] [--workspace=<id>]   (production image)

Repairs documents moved to the trash before their rows were set aside (#671,
#1197, #1217): a row in another document that copies one of theirs stayed
hidden, so the payment counted nowhere. Their rows are set aside now, as moving
a document to the trash does today: the copies count in their place, and
restoring the document gives its rows their place back. Take a database backup
first. Run it without --dry-run only after reading the dry run.

A document with a row on a filed tax return is left whole and reported as left
for a person. Output is counts per
workspace; nothing about any single row or document is printed. A second run
changes nothing.

Options:
  --dry-run          Count what would change, write nothing
  --workspace=<id>   Only this workspace
  --help             Show this help
`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const line = (id: string, c: RepairCounts) =>
  `workspace ${id}: documents in the trash ${c.statements}, to repair ${c.statementsToRepair}, ` +
  `rows set aside ${c.rowsSetAside}, copies counting instead ${c.copiesCounting}, ` +
  `left for a person (a row on a filed return) ${c.needsPerson}, failed ${c.failed}`;

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  if (args.has('--help') || args.has('-h')) {
    console.log(HELP_TEXT.trim());
    return;
  }
  const unknown = argv.filter(arg => arg !== '--dry-run' && !arg.startsWith('--workspace='));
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
  const dryRun = args.has('--dry-run');
  try {
    await AppDataSource.initialize();
    console.log(dryRun ? 'Dry run: nothing is written.' : 'Repairing documents in the trash...');
    const result = await repairTrashedCopies(AppDataSource, {
      dryRun,
      workspaceId,
      onFailure: (workspace, id, reason) =>
        console.error(`workspace ${workspace}: document ${id} failed (${reason}); left as it was`),
      onWorkspace: (id, counts) => console.log(line(id, counts)),
    });
    const rows = Object.values(result).reduce((sum, counts) => sum + counts.rowsSetAside, 0);
    const failed = Object.values(result).reduce((sum, counts) => sum + counts.failed, 0);
    if (dryRun) {
      console.log(`Dry run: ${rows} rows would be set aside.`);
    } else {
      const recorded = await recordRepairRun(AppDataSource, result);
      console.log(`Done: ${rows} rows set aside.${recorded ? ' One audit event written.' : ''}`);
    }
    const people = Object.values(result).reduce((sum, counts) => sum + counts.needsPerson, 0);
    if (people > 0) {
      console.log(
        `${people} documents in the trash were left as they are: a row of each is on a filed ` +
          'return, so setting the rest aside would drop that row out of every total. Until a ' +
          'person restores such a document or unlocks the row, the payments of its locked rows ' +
          'are missing from every total.',
      );
    }
    if (failed > 0) {
      console.error(`${failed} documents failed and were left as they were. Running it again is safe.`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('Repair failed:', error instanceof Error ? error.name : 'Error');
    process.exitCode = 1;
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  }
}

main();
