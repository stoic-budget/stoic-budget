import { useEffect, useState } from 'react';
import apiClient from '@/app/lib/api';
import { checkContract } from '@/app/lib/query-fn-schema';

/**
 * Whether the current workspace sends its backups to a WebDAV destination
 * (#1214). Asked only while `enabled` (the delete dialog is open); a failed
 * read counts as "no", so the option is offered only when it is certain.
 */
export function useRemoteBackupDestination(enabled: boolean): boolean {
  const [remote, setRemote] = useState(false);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    apiClient
      .get('/backups/config')
      // Not set up yet: the null arrives as an empty body.
      .then(response =>
        checkContract('BackupConfiguration', response.data || null, '/backups/config'),
      )
      .then(config => {
        if (!cancelled) {
          setRemote(config?.destinationKind === 'nextcloud');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRemote(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return remote;
}
