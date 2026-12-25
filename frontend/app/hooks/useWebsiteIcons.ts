'use client';

import { useQuery } from '@tanstack/react-query';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/**
 * Whether this server fetches website icons (WEBSITE_ICONS_ENABLED): null
 * until known. It changes only with a restart, so it is asked once.
 */
export function useWebsiteIcons(): boolean | null {
  const query = useQuery({
    queryKey: queryKeys.websiteIcons(),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/vendor-icons', signal, contract: 'WebsiteIconsStatus' }),
    staleTime: Number.POSITIVE_INFINITY,
  });
  return query.data?.enabled ?? null;
}
