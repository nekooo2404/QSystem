import * as stylex from '@stylexjs/stylex';
import { borderVars, colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';

export const settingStyles = stylex.create({
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-5'],
    width: '100%',
    minWidth: 0,
  },
  stack: {
    display: 'grid',
    gap: spacingVars['--spacing-4'],
  },
  sectionCard: {
    width: '100%',
  },
  appearanceGroup: {
    display: 'grid',
    gap: spacingVars['--spacing-2'],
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
  prefsList: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'grid',
    gap: spacingVars['--spacing-2'],
  },
  prefRow: {
    paddingTop: spacingVars['--spacing-1'],
    paddingBottom: spacingVars['--spacing-1'],
  },
});
