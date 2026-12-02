'use client';

import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import {
  borderVars,
  colorVars,
  radiusVars,
  spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import type { CrmPageInfo } from '../types/crm.types';

const footerStyles = stylex.create({
  root: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    padding: `${spacingVars['--spacing-3']} ${spacingVars['--spacing-4']}`,
    marginTop: spacingVars['--spacing-3'],
    borderRadius: radiusVars['--radius-container'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
    backgroundColor: colorVars['--color-background-surface'],
  },
});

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
    <div {...stylex.props(footerStyles.root)}>
      <HStack gap={1} align="center" wrap="wrap">
        <Text as="span" size="sm" color="secondary" hasTabularNumbers>
          Đã tải <Text as="span" size="sm" weight="semibold" color="primary">{loadedCount}</Text>
          {typeof pageInfo.total === 'number' ? (
            <>
              {' '}
              / <Text as="span" size="sm" weight="semibold" color="primary">{pageInfo.total}</Text>
            </>
          ) : null}{' '}
          {entityLabel}
        </Text>
      </HStack>
      {pageInfo.hasNextPage ? (
        <Button
          type="button"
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
