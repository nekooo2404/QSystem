'use client';

import * as React from 'react';
import { Button } from '@astryxdesign/core';
import type { CrmPageInfo } from '../types/crm.types';

export interface CrmPaginationFooterProps {
  loadedCount: number;
  pageInfo: CrmPageInfo;
  isLoadingMore: boolean;
  entityLabel: string;
  onLoadMore: () => void;
}

export function CrmPaginationFooter({
  loadedCount,
  pageInfo,
  isLoadingMore,
  entityLabel,
  onLoadMore,
}: CrmPaginationFooterProps): React.JSX.Element | null {
  if (!pageInfo.hasNextPage && (pageInfo.total === undefined || loadedCount >= pageInfo.total)) {
    return null;
  }

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        padding: '12px 16px',
        marginTop: '12px',
        borderRadius: '10px',
        border: '1px solid var(--ax-border-subtle, rgba(148, 163, 184, 0.25))',
        background: 'var(--ax-bg-surface, transparent)',
        fontSize: 'var(--font-size-sm, 0.875rem)',
      }}
    >
      <span style={{ color: 'var(--ax-text-secondary, #64748b)' }}>
        Đã tải <strong>{loadedCount}</strong>
        {typeof pageInfo.total === 'number' ? (
          <>
            {' '}
            / <strong>{pageInfo.total}</strong>
          </>
        ) : null}{' '}
        {entityLabel}
      </span>
      {pageInfo.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          isDisabled={isLoadingMore}
          label={isLoadingMore ? 'Đang tải thêm...' : `Tải thêm ${entityLabel}`}
          onClick={onLoadMore}
        />
      ) : null}
    </div>
  );
}
