import * as stylex from '@stylexjs/stylex';
import {
  borderVars,
  colorVars,
  fontWeightVars,
  radiusVars,
  spacingVars,
  textSizeVars,
  typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';

export const routeBoundaryStyles = stylex.create({
  viewport: {
    minHeight: '100dvh',
    width: '100%',
    backgroundColor: colorVars['--color-background-body'],
    color: colorVars['--color-text-primary'],
  },
  card: {
    width: '100%',
    maxWidth: '500px',
  },
  brandBadge: {
    display: 'inline-grid',
    placeItems: 'center',
    width: '32px',
    height: '32px',
    borderRadius: radiusVars['--radius-element'],
    backgroundColor: colorVars['--color-accent'],
    color: colorVars['--color-on-accent'],
    fontFamily: typographyVars['--font-family-heading'],
    fontWeight: fontWeightVars['--font-weight-semibold'],
    fontSize: textSizeVars['--font-size-base'],
  },
  errorBadge: {
    display: 'inline-grid',
    placeItems: 'center',
    width: '32px',
    height: '32px',
    borderRadius: radiusVars['--radius-element'],
    backgroundColor: colorVars['--color-error-muted'],
    color: colorVars['--color-text-error'],
  },
  brandName: {
    fontFamily: typographyVars['--font-family-heading'],
    fontWeight: fontWeightVars['--font-weight-semibold'],
    fontSize: textSizeVars['--font-size-base'],
    color: colorVars['--color-text-primary'],
  },
  digestCode: {
    fontFamily: typographyVars['--font-family-code'],
    fontVariantNumeric: 'tabular-nums',
    color: colorVars['--color-text-primary'],
  },
  workspaceLoadingWrap: {
    width: '100%',
    maxWidth: '1536px',
    marginInline: 'auto',
  },
  workspaceLoadingCard: {
    width: '100%',
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
  },
  actionsRow: {
    paddingTop: spacingVars['--spacing-1'],
  },
});
