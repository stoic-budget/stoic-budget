import * as path from 'node:path';
import { In, LessThan, type Repository } from 'typeorm';
import { BackupConfiguration, BackupRun, BackupRunStatus } from '../../entities';

/** No backup takes this long: a run still marked running died with its process. */
const ABANDONED_AFTER_MS = 6 * 60 * 60 * 1000;

export async function failAbandonedRuns(runs: Repository<BackupRun>, now: Date): Promise<void> {
  await runs.update(
    {
      status: BackupRunStatus.RUNNING,
      startedAt: LessThan(new Date(now.getTime() - ABANDONED_AFTER_MS)),
    },
    {
      status: BackupRunStatus.FAILED,
      finishedAt: now,
      errorMessage: 'The server stopped before the backup finished',
    },
  );
}

/** Retention removed these archives: their runs must not go on offering a download. */
export async function forgetRemovedArchives(
  runs: Repository<BackupRun>,
  configuration: Pick<BackupConfiguration, 'id' | 'workspaceId'>,
  removed: string[],
): Promise<void> {
  if (removed.length === 0) return;
  const gone = new Set(removed.map(file => path.posix.basename(file)));
  const where = { configurationId: configuration.id, workspaceId: configuration.workspaceId };
  const kept = await runs.find({
    where: { ...where, status: BackupRunStatus.SUCCEEDED },
    select: { id: true, destinationFile: true },
  });
  const ids = kept
    .filter(run => run.destinationFile && gone.has(path.posix.basename(run.destinationFile)))
    .map(run => run.id);
  if (ids.length > 0) await runs.update({ ...where, id: In(ids) }, { destinationFile: null });
}
