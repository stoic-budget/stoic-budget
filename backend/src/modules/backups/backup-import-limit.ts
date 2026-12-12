const DEFAULT_LIMIT_MB = 200;

/**
 * The largest archive an import accepts. A workspace with many documents can
 * outgrow the default; whoever runs the server raises it, memory permitting.
 */
export function backupImportLimitBytes(env: NodeJS.ProcessEnv = process.env): number {
  const megabytes = Number(env.BACKUP_IMPORT_MAX_MB);
  return (megabytes > 0 ? megabytes : DEFAULT_LIMIT_MB) * 1024 * 1024;
}

/** Says in the log, at the time it is made, that a backup is too large to import back. */
export function warnIfOverImportLimit(
  logger: { warn(message: string): void },
  bytes: number,
): void {
  if (bytes > backupImportLimitBytes()) {
    logger.warn(
      `This backup is ${Math.ceil(bytes / 1024 / 1024)} MB, more than an import accepts: set BACKUP_IMPORT_MAX_MB before restoring it`,
    );
  }
}
