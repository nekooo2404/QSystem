'use client';

import * as React from 'react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Grid, type GridColumns } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

export type KpiTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'error';

export interface KpiItem {
  id?: string;
  label: React.ReactNode;
  value: React.ReactNode;
  note?: React.ReactNode;
  delta?: React.ReactNode;
  tone?: KpiTone;
}

export interface KpiGridProps {
  items: ReadonlyArray<KpiItem>;
  columns?: GridColumns;
  ariaLabel?: string;
  xstyle?: stylex.StyleXStyles;
}

const TONE_TO_BADGE_VARIANT: Record<KpiTone, BadgeVariant> = {
  neutral: 'neutral',
  accent: 'info',
  info: 'info',
  success: 'success',
  warning: 'warning',
  error: 'error',
};

const styles = stylex.create({
  grid: {
    width: '100%',
  },
  card: {
    minWidth: 0,
  },
  cardAccent: {
    borderColor: colorVars['--color-accent'],
  },
  value: {
    lineHeight: 1.15,
  },
  note: {
    margin: 0,
  },
});

/**
 * Single KPI metric card with tabular numerals and optional delta badge.
 */
export function KpiCard({ label, value, note, delta, tone = 'neutral' }: KpiItem) {
  return (
    <Card
      variant="default"
      padding={4}
      xstyle={[styles.card, tone === 'accent' && styles.cardAccent]}
    >
      <VStack gap={1.5}>
        <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
          <Text type="supporting" color="secondary" weight="medium">
            {label}
          </Text>
          {delta != null ? <Badge variant={TONE_TO_BADGE_VARIANT[tone]} label={delta} /> : null}
        </HStack>
        <Text as="div" type="display-3" weight="semibold" hasTabularNumbers xstyle={styles.value}>
          {value}
        </Text>
        {note ? (
          <Text as="p" type="supporting" color="secondary" xstyle={styles.note}>
            {note}
          </Text>
        ) : null}
      </VStack>
    </Card>
  );
}

/**
 * Responsive grid of `KpiCard` metrics using Astryx `<Grid>`.
 */
export function KpiGrid({
  items,
  columns = { minWidth: 210, max: 4 },
  ariaLabel,
  xstyle,
}: KpiGridProps) {
  return (
    <Grid
      columns={columns}
      gap={3}
      role={ariaLabel ? 'region' : undefined}
      aria-label={ariaLabel}
      xstyle={[styles.grid, xstyle]}
    >
      {items.map((item, index) => (
        <KpiCard key={item.id ?? String(index)} {...item} />
      ))}
    </Grid>
  );
}
