'use client';

import * as React from 'react';
import type { CrmListParams, CrmPageInfo, CrmPaginatedResult, CrmQueryOptions } from '../types/crm.types';

export interface UseCrmPaginatedListOptions<T extends { id: string }> {
  fetcher: (params?: CrmListParams, options?: CrmQueryOptions) => Promise<CrmPaginatedResult<T>>;
  initialItems?: T[];
  pageSize?: number;
  enabled?: boolean;
  useCache?: boolean;
}

export interface UseCrmPaginatedListReturn<T> {
  items: T[];
  setItems: React.Dispatch<React.SetStateAction<T[]>>;
  pageInfo: CrmPageInfo;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
  refresh: () => Promise<void>;
}

function mergeUniqueById<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const seen = new Set(prev.map((item) => item.id));
  const merged = [...prev];
  for (const item of next) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export function useCrmPaginatedList<T extends { id: string }>({
  fetcher,
  initialItems = [],
  pageSize = 50,
  enabled = true,
  useCache = false,
}: UseCrmPaginatedListOptions<T>): UseCrmPaginatedListReturn<T> {
  const [items, setItems] = React.useState<T[]>(initialItems);
  const [pageInfo, setPageInfo] = React.useState<CrmPageInfo>({
    hasNextPage: false,
    nextCursor: null,
    limit: pageSize,
  });
  const [isLoading, setIsLoading] = React.useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);

  const abortRef = React.useRef<AbortController | null>(null);

  const refresh = React.useCallback(async () => {
    if (!enabled) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);
    setError(null);
    try {
      const page = await fetcher(
        { limit: pageSize },
        { useCache, signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setItems(page.items);
      setPageInfo(page.pageInfo);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu.');
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [enabled, fetcher, pageSize, useCache]);

  const loadMore = React.useCallback(async () => {
    if (!enabled || isLoadingMore || !pageInfo.hasNextPage || !pageInfo.nextCursor) return;
    setIsLoadingMore(true);
    setError(null);
    try {
      const page = await fetcher({
        cursor: pageInfo.nextCursor,
        limit: pageInfo.limit || pageSize,
      });
      setItems((prev) => mergeUniqueById(prev, page.items));
      setPageInfo(page.pageInfo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải thêm dữ liệu.');
    } finally {
      setIsLoadingMore(false);
    }
  }, [enabled, fetcher, isLoadingMore, pageInfo, pageSize]);

  React.useEffect(() => {
    void refresh();
    return () => {
      abortRef.current?.abort();
    };
  }, [refresh]);

  return {
    items,
    setItems,
    pageInfo,
    isLoading,
    isLoadingMore,
    error,
    loadMore,
    refresh,
  };
}
