import * as stylex from '@stylexjs/stylex';
import { borderVars, colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';

export const accountStyles = stylex.create({
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-5'],
    width: '100%',
    minWidth: 0,
  },
  profileIdentityRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-4'],
    flexWrap: 'wrap',
  },
  profileIdentityMain: {
    display: 'flex',
    alignItems: 'center',
    gap: spacingVars['--spacing-3'],
    minWidth: 0,
  },
  profileIdentityMeta: {
    display: 'grid',
    gap: spacingVars['--spacing-1'],
    minWidth: 0,
  },
  profileEmail: {
    overflowWrap: 'anywhere',
  },
  profileActions: {
    display: 'flex',
    alignItems: 'center',
    gap: spacingVars['--spacing-2'],
    flexWrap: 'wrap',
  },
  visuallyHiddenInput: {
    position: 'absolute',
    clipPath: 'inset(50%)',
    overflow: 'hidden',
    width: '1px',
    height: '1px',
    margin: '-1px',
    padding: 0,
    borderWidth: 0,
    whiteSpace: 'nowrap',
  },
  avatarStatusText: {
    marginTop: spacingVars['--spacing-1'],
  },
  avatarErrorText: {
    color: colorVars['--color-text-error'],
  },
  stack: {
    display: 'grid',
    gap: spacingVars['--spacing-4'],
    minWidth: 0,
  },
  sectionCard: {
    width: '100%',
    minWidth: 0,
  },
  formGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: spacingVars['--spacing-4'],
    '@media (max-width: 640px)': {
      gridTemplateColumns: '1fr',
    },
  },
  formActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: spacingVars['--spacing-2'],
    marginTop: spacingVars['--spacing-4'],
    flexWrap: 'wrap',
  },
  secList: {
    display: 'grid',
    gap: spacingVars['--spacing-3'],
  },
  secRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    paddingBottom: spacingVars['--spacing-3'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
    flexWrap: 'wrap',
  },
  secRowLast: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-3'],
    flexWrap: 'wrap',
  },
  secIcon: {
    flexShrink: 0,
    color: colorVars['--color-icon-accent'],
  },
  secMain: {
    flexGrow: 1,
    minWidth: 0,
    display: 'grid',
    gap: spacingVars['--spacing-0-5'],
  },
  appearanceGroup: {
    display: 'grid',
    gap: spacingVars['--spacing-2'],
  },
});
