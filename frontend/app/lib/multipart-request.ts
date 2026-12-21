import type { InternalAxiosRequestConfig } from 'axios';

/**
 * The API client defaults to a JSON content type, and axios then turns a
 * `FormData` body into JSON instead of sending the file. Dropping the type for
 * a form lets axios and the browser pick `multipart/form-data` with its boundary.
 */
export function withMultipartBody(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    config.headers.delete('Content-Type');
  }
  return config;
}
