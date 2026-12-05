'use client';

import * as React from 'react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import type { GridColumns } from '@astryxdesign/core/Grid';
import { Text } from '@astryxdesign/core/Text';
import {
  borderVars,
  colorVars,
  fontWeightVars,
  spacingVars,
  textSizeVars,
  typographyVars,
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
  /** Optional inline icon rendered unobtrusively alongside the metric label. */
  icon?: React.ReactNode;
  tone?: KpiTone;
}

export interface KpiGridProps {
  items: ReadonlyArray<KpiItem>;
  /** Kept for API compatibility; unified hairline grid automatically balances columns to prevent 3+1 orphans. */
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
  stripCard: {
    width: '100%',
    minWidth: 0,
    overflow: 'hidden',
  },
  stripGrid: {
    display: 'grid',
    width: 'calc(100% + 1px)',
    marginTop: '-1px',
    marginInlineStart: '-1px',
    backgroundColor: colorVars['--color-background-card'],
  },
  cols1: {
    gridTemplateColumns: 'minmax(0, 1fr)',
  },
  cols2: {
    gridTemplateColumns: 'minmax(0, 1fr)',
    '@media (min-width: 480px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
  },
  cols3: {
    gridTemplateColumns: 'minmax(0, 1fr)',
    '@media (min-width: 600px)': {
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    },
  },
  cols4: {
    gridTemplateColumns: 'minmax(0, 1fr)',
    '@media (min-width: 420px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
    '@media (min-width: 720px)': {
      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    },
  },
  cols5: {
    gridTemplateColumns: 'minmax(0, 1fr)',
    '@media (min-width: 420px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
    '@media (min-width: 720px)': {
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    },
    '@media (min-width: 1024px)': {
      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
    },
  },
  colsMany: {
    gridTemplateColumns: 'minmax(0, 1fr)',
    '@media (min-width: 420px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
    '@media (min-width: 720px)': {
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    },
  },
  cell: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: spacingVars['--spacing-1'],
    minWidth: 0,
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-4'],
    backgroundColor: colorVars['--color-background-card'],
    borderTopWidth: borderVars['--border-width'],
    borderTopStyle: 'solid',
    borderTopColor: colorVars['--color-border'],
    borderInlineStartWidth: borderVars['--border-width'],
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: colorVars['--color-border'],
  },
  standaloneCard: {
    minWidth: 0,
  },
  standaloneBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-1'],
    minWidth: 0,
  },
  labelRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    minWidth: 0,
  },
  labelGroup: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacingVars['--spacing-1-5'],
    minWidth: 0,
    flexGrow: 1,
  },
  toneDot: {
    width: '6px',
    height: '6px',
    borderRadius: '9999px',
    flexShrink: 0,
    backgroundColor: colorVars['--color-icon-secondary'],
  },
  toneDotAccent: {
    backgroundColor: colorVars['--color-accent'],
  },
  toneDotInfo: {
    backgroundColor: colorVars['--color-info'],
  },
  toneDotSuccess: {
    backgroundColor: colorVars['--color-success'],
  },
  toneDotWarning: {
    backgroundColor: colorVars['--color-warning'],
  },
  toneDotError: {
    backgroundColor: colorVars['--color-error'],
  },
  inlineIcon: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    color: colorVars['--color-icon-secondary'],
  },
  inlineIconAccent: {
    color: colorVars['--color-accent'],
  },
  inlineIconInfo: {
    color: colorVars['--color-info'],
  },
  inlineIconSuccess: {
    color: colorVars['--color-success'],
  },
  inlineIconWarning: {
    color: colorVars['--color-warning'],
  },
  inlineIconError: {
    color: colorVars['--color-error'],
  },
  labelText: {
    minWidth: 0,
    fontSize: textSizeVars['--font-size-xs'],
    fontWeight: fontWeightVars['--font-weight-medium'],
    color: colorVars['--color-text-secondary'],
    lineHeight: 1.35,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  valueRow: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    minWidth: 0,
    marginTop: '2px',
  },
  valueText: {
    fontFamily: typographyVars['--font-family-heading'],
    fontSize: '1.5rem',
    fontWeight: fontWeightVars['--font-weight-semibold'],
    lineHeight: 1.15,
    letterSpacing: '-0.025em',
    fontVariantNumeric: 'tabular-nums',
    color: colorVars['--color-text-primary'],
    overflowWrap: 'break-word',
    minWidth: 0,
  },
  valueTextError: {
    color: colorVars['--color-error'],
  },
  noteText: {
    margin: 0,
    fontSize: textSizeVars['--font-size-xs'],
    lineHeight: 1.35,
    color: colorVars['--color-text-secondary'],
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
});

function getDotToneStyle(tone: KpiTone) {
  switch (tone) {
    case 'accent':
      return styles.toneDotAccent;
    case 'info':
      return styles.toneDotInfo;
    case 'success':
      return styles.toneDotSuccess;
    case 'warning':
      return styles.toneDotWarning;
    case 'error':
      return styles.toneDotError;
    default:
      return undefined;
  }
}

function getIconToneStyle(tone: KpiTone) {
  switch (tone) {
    case 'accent':
      return styles.inlineIconAccent;
    case 'info':
      return styles.inlineIconInfo;
    case 'success':
      return styles.inlineIconSuccess;
    case 'warning':
      return styles.inlineIconWarning;
    case 'error':
      return styles.inlineIconError;
    default:
      return undefined;
  }
}

function getGridColumnStyle(count: number) {
  if (count <= 1) return styles.cols1;
  if (count === 2) return styles.cols2;
  if (count === 3) return styles.cols3;
  if (count === 4) return styles.cols4;
  if (count === 5) return styles.cols5;
  return styles.colsMany;
}

function KpiMetricContent({ label, value, note, delta, icon, tone = 'neutral' }: KpiItem) {
  return (
    <>
      <div {...stylex.props(styles.labelRow)}>
        <span {...stylex.props(styles.labelGroup)}>
          {icon ? (
            <span aria-hidden="true" {...stylex.props(styles.inlineIcon, getIconToneStyle(tone))}>
              {icon}
            </span>
          ) : tone !== 'neutral' ? (
            <span aria-hidden="true" {...stylex.props(styles.toneDot, getDotToneStyle(tone))} />
          ) : null}
          <span {...stylex.props(styles.labelText)}>{label}</span>
        </span>
        {delta != null ? (
          <Badge variant={TONE_TO_BADGE_VARIANT[tone]} label={delta} />
        ) : null}
      </div>

      <div {...stylex.props(styles.valueRow)}>
        <span {...stylex.props(styles.valueText, tone === 'error' && styles.valueTextError)}>
          {value}
        </span>
      </div>

      {note ? (
        <Text as="p" type="supporting" color="secondary" xstyle={styles.noteText}>
          {note}
        </Text>
      ) : null}
    </>
  );
}

/**
 * Standalone KPI metric card with restrained hierarchy:
 * muted label + subtle semantic indicator, crisp tabular value, and optional concise note.
 */
export function KpiCard(props: KpiItem) {
  return (
    <Card variant="default" padding={3} xstyle={styles.standaloneCard}>
      <div {...stylex.props(styles.standaloneBody)}>
        <KpiMetricContent {...props} />
      </div>
    </Card>
  );
}

/**
 * Unified single-surface hairline KPI metric strip.
 * Keeps 4 metrics on a single balanced horizontal row on desktop (2×2 on tablet,
 * 1-col on mobile) — eliminating separate boxed cards, floating icon tiles, and
 * awkward 3+1 orphan wraps.
 */
export function KpiGrid({ items, ariaLabel, xstyle }: KpiGridProps) {
  if (items.length === 0) return null;

  return (
    <Card
      variant="default"
      padding={0}
      role={ariaLabel ? 'region' : undefined}
      aria-label={ariaLabel}
      xstyle={[styles.stripCard, xstyle]}
    >
      <div {...stylex.props(styles.stripGrid, getGridColumnStyle(items.length))}>
        {items.map((item, index) => (
          <div key={item.id ?? String(index)} {...stylex.props(styles.cell)}>
            <KpiMetricContent {...item} />
          </div>
        ))}
      </div>
    </Card>
  );
}
