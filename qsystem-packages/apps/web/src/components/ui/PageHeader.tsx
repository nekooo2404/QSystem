'use client';

import * as React from 'react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

export interface PageHeaderBreadcrumb {
  label: React.ReactNode;
  href?: string;
  onClick?: (event: React.MouseEvent) => void;
  isCurrent?: boolean;
}

export interface PageHeaderBadgeConfig {
  label: React.ReactNode;
  variant?: BadgeVariant;
}

export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  breadcrumbs?: ReadonlyArray<PageHeaderBreadcrumb> | React.ReactNode;
  actions?: React.ReactNode;
  badge?: React.ReactNode | PageHeaderBadgeConfig;
  xstyle?: stylex.StyleXStyles;
}

function isBadgeConfig(value: unknown): value is PageHeaderBadgeConfig {
  return (
    typeof value === 'object' &&
    value !== null &&
    !React.isValidElement(value) &&
    'label' in value
  );
}

function isBreadcrumbList(
  value: PageHeaderProps['breadcrumbs'],
): value is ReadonlyArray<PageHeaderBreadcrumb> {
  return Array.isArray(value);
}

const styles = stylex.create({
  wrapper: {
    width: '100%',
  },
  header: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    width: '100%',
  },
  headingCol: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'min(100%, 240px)',
  },
  title: {
    minWidth: 0,
    overflowWrap: 'break-word',
  },
  subtitle: {
    margin: 0,
    overflowWrap: 'break-word',
  },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacingVars['--spacing-2'],
    maxWidth: '100%',
    minWidth: 0,
  },
});

/**
 * Workspace page header with optional breadcrumbs, badge, subtitle, and trailing actions.
 */
export function PageHeader({
  title,
  subtitle,
  breadcrumbs,
  actions,
  badge,
  xstyle,
}: PageHeaderProps) {
  const renderedBreadcrumbs = isBreadcrumbList(breadcrumbs) ? (
    breadcrumbs.length > 0 ? (
      <Breadcrumbs variant="supporting">
        {breadcrumbs.map((crumb, index) => (
          <BreadcrumbItem
            key={typeof crumb.label === 'string' ? `${crumb.label}-${index}` : index}
            href={crumb.href}
            onClick={crumb.onClick}
            isCurrent={crumb.isCurrent ?? index === breadcrumbs.length - 1}
          >
            {crumb.label}
          </BreadcrumbItem>
        ))}
      </Breadcrumbs>
    ) : null
  ) : (
    breadcrumbs
  );

  const renderedBadge =
    badge == null ? null : isBadgeConfig(badge) ? (
      <Badge label={badge.label} variant={badge.variant ?? 'neutral'} />
    ) : typeof badge === 'string' || typeof badge === 'number' ? (
      <Badge label={badge} variant="neutral" />
    ) : (
      badge
    );

  return (
    <VStack gap={2} xstyle={[styles.wrapper, xstyle]}>
      {renderedBreadcrumbs}
      <div {...stylex.props(styles.header)}>
        <VStack gap={1} xstyle={styles.headingCol}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Heading level={1} xstyle={styles.title}>
              {title}
            </Heading>
            {renderedBadge}
          </HStack>
          {subtitle ? (
            <Text as="p" type="supporting" color="secondary" xstyle={styles.subtitle}>
              {subtitle}
            </Text>
          ) : null}
        </VStack>
        {actions ? (
          <HStack gap={2} vAlign="center" wrap="wrap" xstyle={styles.actions}>
            {actions}
          </HStack>
        ) : null}
      </div>
    </VStack>
  );
}
