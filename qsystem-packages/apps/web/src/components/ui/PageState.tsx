'use client';

import * as React from 'react';
import { Inbox, RefreshCw } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import {
  borderVars,
  colorVars,
  radiusVars,
  spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

export type PageStateKind = 'loading' | 'empty' | 'error' | 'ready';

export interface LoadingSkeletonProps {
  /** Number of placeholder rows matching the target list or table density. */
  rows?: number;
  label?: string;
}

export interface WorkspaceSkeletonProps {
  /** Visible status banner title shown while loading complex dashboards/reports. */
  statusTitle?: string;
  /** Secondary helper line shown inside the loading status banner. */
  statusDescription?: string;
  /** Number of KPI placeholder cards (default 4). */
  kpiCount?: number;
  /** Table section heading shown above placeholder rows. */
  tableTitle?: string;
  /** Optional column headers matching the target table structure. */
  tableColumns?: ReadonlyArray<string>;
  /** Number of placeholder table rows (default 5). */
  rows?: number;
  label?: string;
}

export interface EmptyStateProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Optional icon displayed in the Sapphire rounded badge above the heading. */
  icon?: React.ReactNode;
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
  emptyIcon?: React.ReactNode;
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
    paddingBlock: spacingVars['--spacing-8'],
    paddingInline: spacingVars['--spacing-4'],
  },
  emptyBody: {
    maxWidth: '420px',
    marginInline: 'auto',
  },
  emptyIconBox: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '44px',
    height: '44px',
    borderRadius: radiusVars['--radius-container'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
    backgroundColor: colorVars['--color-accent-muted'],
    color: colorVars['--color-icon-accent'],
    marginBottom: spacingVars['--spacing-1'],
  },
  emptyAction: {
    marginTop: spacingVars['--spacing-2'],
  },
  skeletonBanner: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: spacingVars['--spacing-3'],
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-4'],
    borderRadius: radiusVars['--radius-container'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border-emphasized'],
    backgroundColor: colorVars['--color-accent-muted'],
  },
  skeletonBannerIcon: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: colorVars['--color-icon-accent'],
    paddingTop: '2px',
    flexShrink: 0,
  },
  skeletonTableHead: {
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-5'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
  skeletonColsRow: {
    display: 'grid',
    gap: spacingVars['--spacing-3'],
    paddingBlock: spacingVars['--spacing-2'],
    paddingInline: spacingVars['--spacing-5'],
    backgroundColor: colorVars['--color-background-muted'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
  skeletonTableRow: {
    display: 'grid',
    gap: spacingVars['--spacing-3'],
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-5'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
    ':last-child': {
      borderBottomWidth: '0px',
    },
  },
  skeletonKpiCell: {
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-4'],
  },
  skeletonKpiCellDivider: {
    borderInlineStartWidth: borderVars['--border-width'],
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: colorVars['--color-border'],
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
 * Layout-matched workspace skeleton preserving KPI cards and data table geometry
 * while async report/list requests settle (Sapphire Enterprise standard).
 */
export function WorkspaceSkeleton({
  statusTitle,
  statusDescription,
  kpiCount = 4,
  tableTitle,
  tableColumns = ['Mục', 'Giá trị', 'Trạng thái', 'Cập nhật'],
  rows = 5,
  label = 'Đang tải dữ liệu',
}: WorkspaceSkeletonProps) {
  const colTemplate = `repeat(${Math.max(2, tableColumns.length)}, minmax(0, 1fr))`;

  return (
    <div role="status" aria-busy="true" aria-label={label} {...stylex.props(styles.region)}>
      <VStack gap={4}>
        {statusTitle ? (
          <div {...stylex.props(styles.skeletonBanner)}>
            <span aria-hidden="true" {...stylex.props(styles.skeletonBannerIcon)}>
              <RefreshCw size={16} strokeWidth={1.6} />
            </span>
            <VStack gap={0.5}>
              <Text size="sm" weight="semibold">
                {statusTitle}
              </Text>
              {statusDescription ? (
                <Text type="supporting" color="secondary">
                  {statusDescription}
                </Text>
              ) : null}
            </VStack>
          </div>
        ) : null}

        {kpiCount > 0 ? (
          <Card padding={0}>
            <Grid columns={{ minWidth: 150, max: Math.min(4, kpiCount) }} gap={0} xstyle={styles.region}>
              {Array.from({ length: kpiCount }, (_, idx) => (
                <div
                  key={idx}
                  {...stylex.props(
                    styles.skeletonKpiCell,
                    idx > 0 && styles.skeletonKpiCellDivider,
                  )}
                >
                  <VStack gap={1.5}>
                    <Skeleton width="52%" height={12} radius={2} index={idx} />
                    <Skeleton width="32%" height={24} radius={2} index={idx + 1} />
                    <Skeleton width="60%" height={11} radius={2} index={idx + 2} />
                  </VStack>
                </div>
              ))}
            </Grid>
          </Card>
        ) : null}

        <Card padding={0}>
          {tableTitle ? (
            <div {...stylex.props(styles.skeletonTableHead)}>
              <Heading level={2}>{tableTitle}</Heading>
            </div>
          ) : null}
          <div
            {...stylex.props(styles.skeletonColsRow)}
            style={{ gridTemplateColumns: colTemplate }}
          >
            {tableColumns.map((col) => (
              <Text key={col} type="supporting" color="secondary" weight="medium">
                {col}
              </Text>
            ))}
          </div>
          <div>
            {Array.from({ length: rows }, (_, rowIdx) => (
              <div
                key={rowIdx}
                {...stylex.props(styles.skeletonTableRow)}
                style={{ gridTemplateColumns: colTemplate }}
              >
                {tableColumns.map((col, colIdx) => (
                  <Skeleton
                    key={col}
                    width={colIdx === 0 ? '82%' : '64%'}
                    height={16}
                    radius={2}
                    index={rowIdx + colIdx}
                  />
                ))}
              </div>
            ))}
          </div>
        </Card>
      </VStack>
    </div>
  );
}

/**
 * Rich empty state surface with rounded Sapphire icon badge, concise guidance, and CTA slot.
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
  inline = false,
}: EmptyStateProps) {
  const content = (
    <VStack gap={2} hAlign="center" xstyle={styles.emptyBody}>
      <span aria-hidden="true" {...stylex.props(styles.emptyIconBox)}>
        {icon ?? <Inbox size={20} strokeWidth={1.6} aria-hidden="true" />}
      </span>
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
    <Card variant="default" padding={6} xstyle={styles.region} data-state="empty">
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
  emptyIcon,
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
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
        icon={emptyIcon}
      />
    );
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
