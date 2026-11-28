import * as stylex from '@stylexjs/stylex';
import {
  borderVars,
  colorVars,
  fontWeightVars,
  radiusVars,
  spacingVars,
  textSizeVars,
} from '@astryxdesign/core/theme/tokens.stylex';

export const roleDashboardStyles = stylex.create({
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-4'],
    width: '100%',
    minWidth: 0,
  },
  hero: {
    borderColor: colorVars['--color-border-emphasized'],
    backgroundColor: colorVars['--color-background-muted'],
  },
  heroHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-4'],
    flexWrap: 'wrap',
  },
  heroCopy: {
    minWidth: 0,
    flex: '1 1 320px',
  },
  heroKicker: {
    margin: 0,
    color: colorVars['--color-text-accent'],
    fontSize: textSizeVars['--font-size-xs'],
    fontWeight: fontWeightVars['--font-weight-semibold'],
    letterSpacing: '0',
    textTransform: 'uppercase',
  },
  heroTitle: {
    margin: 0,
  },
  heroSubtitle: {
    maxWidth: '62ch',
    margin: 0,
  },
  heroBadge: {
    flexShrink: 0,
  },
  actionGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))',
    gap: spacingVars['--spacing-2'],
    paddingTop: spacingVars['--spacing-4'],
    marginTop: spacingVars['--spacing-4'],
    borderTopWidth: borderVars['--border-width'],
    borderTopStyle: 'solid',
    borderTopColor: colorVars['--color-border'],
  },
  actionButton: {
    justifyContent: 'flex-start',
    minWidth: 0,
  },
  contentGrid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1.45fr) minmax(280px, 0.85fr)',
    alignItems: 'start',
    gap: spacingVars['--spacing-4'],
    width: '100%',
    minWidth: 0,
    '@media (max-width: 960px)': {
      gridTemplateColumns: '1fr',
    },
  },
  panel: {
    minWidth: 0,
    height: '100%',
  },
  panelHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    flexWrap: 'wrap',
    paddingBottom: spacingVars['--spacing-3'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
  panelHeading: {
    minWidth: 0,
  },
  panelList: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-1'],
    paddingTop: spacingVars['--spacing-2'],
  },
  listButton: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    width: '100%',
    minWidth: 0,
    paddingBlock: spacingVars['--spacing-2'],
    paddingInline: spacingVars['--spacing-2'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: 'transparent',
    borderRadius: radiusVars['--radius-inner'],
    backgroundColor: 'transparent',
    color: colorVars['--color-text-primary'],
    fontFamily: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    ':hover': {
      borderColor: colorVars['--color-border'],
      backgroundColor: colorVars['--color-background-muted'],
    },
    ':focus-visible': {
      outlineWidth: '2px',
      outlineStyle: 'solid',
      outlineColor: colorVars['--color-border-emphasized'],
      outlineOffset: '2px',
    },
  },
  listCopy: {
    minWidth: 0,
    flex: '1 1 auto',
  },
  listTitle: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: fontWeightVars['--font-weight-semibold'],
  },
  listMeta: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  metricList: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-3'],
    paddingTop: spacingVars['--spacing-3'],
  },
  metricRow: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) max-content',
    gap: spacingVars['--spacing-3'],
    alignItems: 'center',
  },
  metricLabel: {
    minWidth: 0,
  },
  metricValue: {
    fontWeight: fontWeightVars['--font-weight-semibold'],
    fontVariantNumeric: 'tabular-nums',
  },
  empty: {
    paddingBlock: spacingVars['--spacing-4'],
  },
  secondaryNote: {
    margin: 0,
  },
});
