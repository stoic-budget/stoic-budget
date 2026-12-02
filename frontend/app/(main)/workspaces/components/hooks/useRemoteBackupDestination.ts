import { useEffect, useState } from 'react';
import apiClient from '@/app/lib/api';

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
      .then(response => {
        if (!cancelled) {
          setRemote(response.data?.destinationKind === 'nextcloud');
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
