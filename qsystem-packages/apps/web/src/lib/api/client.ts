import {
  cachedApiFetch,
  invalidateApiCache,
  clearApiCache,
  setCacheSessionScope,
  cancelApiQueries,
  optimisticUpdateCache,
  optimisticUpdateRecord,
  queryKeys,
  type CacheOptions,
  type QueryKey,
} from './cache';
import {
  ApiError,
  buildCsrfHeaders,
  ensureAccessToken,
  getAccessToken,
  rawApiFetch,
  setAccessToken,
  type RawApiFetchInit,
  type ValueSchema,
} from './transport';

export {
  ApiError,
  buildCsrfHeaders,
  cachedApiFetch,
  invalidateApiCache,
  clearApiCache,
  setCacheSessionScope,
  cancelApiQueries,
  optimisticUpdateCache,
  optimisticUpdateRecord,
  queryKeys,
  ensureAccessToken,
  getAccessToken,
  setAccessToken,
  type QueryKey,
  type ValueSchema,
};

export interface ApiFetchInit<T> extends RawApiFetchInit<T> {
  /** If true, routes the request through the in-memory SWR cache and deduplicator. */
  useCache?: boolean;
  /** Custom TTL and cache options when useCache is enabled. */
  cacheOptions?: CacheOptions;
}

export async function apiFetch<T = unknown>(path: string, init: ApiFetchInit<T> = {}): Promise<T> {
  if (init.useCache) {
    const { useCache, cacheOptions, ...rest } = init;
    return cachedApiFetch<T>(path, rest, cacheOptions);
  }
  const { useCache: _useCache, cacheOptions: _cacheOptions, ...rest } = init;
  return rawApiFetch<T>(path, rest);
}
