import { apiBaseUrl } from '@/app/lib/api';

/**
 * Where the browser loads a stored upload from: the API serves /uploads as
 * static files, one level above its /api/v1 base. Read on use, not at import,
 * so a test that mocks the api module without `apiBaseUrl` can still load this.
 */
export const uploadSrc = (path: string): string => `${apiBaseUrl.replace(/\/api\/v1$/, '')}${path}`;
