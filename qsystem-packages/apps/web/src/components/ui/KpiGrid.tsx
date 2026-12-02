'use client';

import * as React from 'react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Grid, type GridColumns } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import {
  borderVars,
  colorVars,
  radiusVars,
  spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

export type KpiTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'error';

export interface KpiItem {
  id?: string;
  label: React.ReactNode;
  value: React.ReactNode;
  note?: React.ReactNode;
  /** Only render verified period-over-period deltas; omit when unverified. */
  delta?: React.ReactNode;
  /** Optional trailing icon displayed inside a Sapphire-tinted rounded badge. */
  icon?: React.ReactNode;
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
    minWidth: 0,
  },
  card: {
    minWidth: 0,
    height: '100%',
    ':hover': {
      borderColor: colorVars['--color-border-emphasized'],
      boxShadow: 'var(--qs-shadow-hover)',
    },
  },
  cardAccent: {
    borderColor: colorVars['--color-border-emphasized'],
  },
  topRow: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    minWidth: 0,
  },
  label: {
    minWidth: 0,
    flexGrow: 1,
    paddingTop: '2px',
    overflowWrap: 'break-word',
  },
  iconTile: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '32px',
    height: '32px',
    borderRadius: '8px',
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
    backgroundColor: colorVars['--color-background-muted'],
    color: colorVars['--color-icon-secondary'],
    flexShrink: 0,
  },
  iconTileSuccess: {
    backgroundColor: colorVars['--color-background-green'],
    borderColor: colorVars['--color-border-green'],
    color: colorVars['--color-icon-green'],
  },
  iconTileWarning: {
    backgroundColor: colorVars['--color-background-yellow'],
    borderColor: colorVars['--color-border-yellow'],
    color: colorVars['--color-icon-yellow'],
  },
  iconTileError: {
    backgroundColor: colorVars['--color-background-red'],
    borderColor: colorVars['--color-border-red'],
    color: colorVars['--color-icon-red'],
  },
  valueRow: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    flexWrap: 'wrap',
  },
  value: {
    lineHeight: 1.12,
    letterSpacing: '-0.03em',
    overflowWrap: 'break-word',
    maxWidth: '100%',
  },
  note: {
    margin: 0,
    overflowWrap: 'break-word',
  },
});

function getIconTileToneStyle(tone: KpiTone) {
  if (tone === 'success') return styles.iconTileSuccess;
  if (tone === 'warning') return styles.iconTileWarning;
  if (tone === 'error') return styles.iconTileError;
  return undefined;
}

/**
 * Single KPI metric card matching QSystem Sapphire Enterprise hierarchy:
 * label + trailing rounded icon tile, bold tabular hero value, and truthful supporting note.
 */
export function KpiCard({ label, value, note, delta, icon, tone = 'neutral' }: KpiItem) {
  return (
    <Card
      variant="default"
      padding={4}
      xstyle={[styles.card, tone === 'accent' && styles.cardAccent]}
    >
      <VStack gap={2}>
        <div {...stylex.props(styles.topRow)}>
          <Text type="supporting" color="secondary" weight="medium" xstyle={styles.label}>
            {label}
          </Text>
          {icon ? (
            <span aria-hidden="true" {...stylex.props(styles.iconTile, getIconTileToneStyle(tone))}>
              {icon}
            </span>
          ) : delta != null ? (
            <Badge variant={TONE_TO_BADGE_VARIANT[tone]} label={delta} />
          ) : null}
        </div>
        <div {...stylex.props(styles.valueRow)}>
          <Text as="div" type="display-3" weight="bold" hasTabularNumbers xstyle={styles.value}>
            {value}
          </Text>
          {icon && delta != null ? (
            <Badge variant={TONE_TO_BADGE_VARIANT[tone]} label={delta} />
          ) : null}
        </div>
        {note ? (
          <HStack gap={1.5} vAlign="center">
            <Text as="p" type="supporting" color="secondary" xstyle={styles.note}>
              {note}
            </Text>
          </HStack>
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
