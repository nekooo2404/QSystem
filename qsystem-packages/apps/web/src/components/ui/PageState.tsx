'use client';

import * as React from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

export type PageStateKind = 'loading' | 'empty' | 'error' | 'ready';

export interface LoadingSkeletonProps {
  /** Number of placeholder rows matching the target list or table density. */
  rows?: number;
  label?: string;
}

export interface EmptyStateProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Render flat without an outer `<Card>` when already inside a Card or Drawer. */
  inline?: boolean;
}

export interface ErrorStateProps {
  title?: React.ReactNode;
  description?: React.ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
}

export interface PageStateProps {
  state: PageStateKind;
  rows?: number;
  loadingLabel?: string;
  emptyTitle?: React.ReactNode;
  emptyDescription?: React.ReactNode;
  emptyAction?: React.ReactNode;
  errorTitle?: React.ReactNode;
  errorDescription?: React.ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  children?: React.ReactNode;
}

const styles = stylex.create({
  region: {
    width: '100%',
  },
  inlineEmpty: {
    width: '100%',
    paddingBlock: spacingVars['--spacing-6'],
    paddingInline: spacingVars['--spacing-4'],
  },
  emptyAction: {
    marginTop: spacingVars['--spacing-2'],
  },
});

/**
 * Accessible loading skeleton block built with Astryx `<Skeleton>`.
 */
export function LoadingSkeleton({ rows = 5, label = 'Đang tải dữ liệu' }: LoadingSkeletonProps) {
  return (
    <div role="status" aria-busy="true" aria-label={label} {...stylex.props(styles.region)}>
      <VStack gap={2}>
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} width="100%" height={36} radius={2} index={index} />
        ))}
      </VStack>
    </div>
  );
}

/**
 * Empty state surface built with Astryx `<Card>` and semantic typography.
 */
export function EmptyState({ title, description, action, inline = false }: EmptyStateProps) {
  const content = (
    <VStack gap={2} hAlign="center">
      <Heading level={3} justify="center">
        {title}
      </Heading>
      {description ? (
        <Text as="p" type="supporting" color="secondary" justify="center">
          {description}
        </Text>
      ) : null}
      {action ? <div {...stylex.props(styles.emptyAction)}>{action}</div> : null}
    </VStack>
  );
  if (inline) {
    return (
      <div {...stylex.props(styles.inlineEmpty)} data-state="empty">
        {content}
      </div>
    );
  }
  return (
    <Card variant="muted" padding={6} xstyle={styles.region} data-state="empty">
      {content}
    </Card>
  );
}

/**
 * Error alert surface built with Astryx `<Banner status="error">` and retry action.
 */
export function ErrorState({
  title = 'Không tải được nội dung',
  description,
  onRetry,
  retryLabel = 'Thử lại',
}: ErrorStateProps) {
  return (
    <div role="alert" data-state="error" {...stylex.props(styles.region)}>
      <Banner
        status="error"
        title={title}
        description={description}
        endContent={
          onRetry ? (
            <Button label={retryLabel} variant="secondary" size="sm" onClick={onRetry} />
          ) : undefined
        }
      />
    </div>
  );
}

/**
 * Unified async state switcher (`loading` | `empty` | `error` | `ready`) for workspace regions.
 */
export function PageState({
  state,
  rows,
  loadingLabel,
  emptyTitle = 'Chưa có dữ liệu',
  emptyDescription,
  emptyAction,
  errorTitle,
  errorDescription,
  onRetry,
  retryLabel,
  children,
}: PageStateProps) {
  if (state === 'loading') {
    return <LoadingSkeleton rows={rows} label={loadingLabel} />;
  }
  if (state === 'empty') {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }
  if (state === 'error') {
    return (
      <ErrorState
        title={errorTitle}
        description={errorDescription}
        onRetry={onRetry}
        retryLabel={retryLabel}
      />
    );
  }
  return <>{children}</>;
}
