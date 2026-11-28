import { defineTheme } from '@astryxdesign/core/theme';
import { themePalette } from '@astryxdesign/core/palette';
import { stoneTheme } from '@astryxdesign/theme-stone/built';

/**
 * QSystem Sapphire Enterprise brand theme extending `@astryxdesign/theme-stone`.
 *
 * Uses `themePalette()` (`astryx-oklch-v2`) seeded from QTS Sapphire-Navy `#2C568F`
 * combined with an explicit 4-tier Sapphire Ink (Dark) / Cool Ice (Light) surface
 * ramp so page canvas, sidebar, cards, muted headers, and popovers separate clearly
 * while preserving WCAG AA contrast in both Light and Dark modes.
 *
 * Pre-compiled via `npm run theme:build` into `qsystem.{js,css,d.ts}`.
 */
const qsystemPalette = themePalette({
  accent: '#2C568F',
  neutral: '#64748B',
  success: '#157339',
  warning: '#A14808',
  danger: '#B91C1C',
  info: '#2C568F',
  vibrancy: 50,
  recipe: 'astryx-oklch-v2',
});

const FONT_TOKENS = {
  '--font-family-heading': 'var(--qs-font-display, "Be Vietnam Pro", system-ui, sans-serif)',
  '--font-family-body': 'var(--qs-font-sans, "IBM Plex Sans", system-ui, sans-serif)',
  '--font-family-code': 'var(--qs-font-mono, "IBM Plex Mono", ui-monospace, monospace)',
} as const;

/**
 * 4-tier Sapphire Enterprise surface & typography tokens (light-dark pairs).
 *
 * Dark ramp (Sapphire Ink):
 * - Body canvas:  #090F1A (deepest canvas)
 * - Sidebar/Top:  #0D1524 (navigation chrome, styled in @layer app)
 * - Card/Surface: #111B2B (elevated workspace cards & panels)
 * - Muted/Raised: #172438 (table headers, inputs, icon tiles, active rows)
 * - Popover:      #142134 (floating menus & dialogs)
 *
 * Light ramp (Cool Ice):
 * - Body canvas:  #F2F6FB
 * - Card/Surface: #FFFFFF
 * - Muted/Raised: #EBF1F8
 * - Popover:      #FFFFFF
 */
const SAPPHIRE_ENTERPRISE_TOKENS = {
  '--color-background-body': 'light-dark(#F2F6FB, #090F1A)',
  '--color-background-card': 'light-dark(#FFFFFF, #111B2B)',
  '--color-background-surface': 'light-dark(#FFFFFF, #111B2B)',
  '--color-background-muted': 'light-dark(#EBF1F8, #172438)',
  '--color-background-popover': 'light-dark(#FFFFFF, #142134)',
  '--color-border': 'light-dark(#DCE5F0, #1F2E44)',
  '--color-border-emphasized': 'light-dark(#C2D1E5, #2E4361)',
  '--color-text-primary': 'light-dark(#0F1C2E, #F1F5FB)',
  '--color-text-secondary': 'light-dark(#4D6078, #8E9FB8)',
  '--color-text-disabled': 'light-dark(#8999AE, #4C5E78)',
  '--color-icon-primary': 'light-dark(#0F1C2E, #F1F5FB)',
  '--color-icon-secondary': 'light-dark(#526680, #8E9FB8)',
  '--color-accent': 'light-dark(#2c568f, #79adf6)',
  '--color-on-accent': 'light-dark(#ffffff, #0c1119)',
  '--color-accent-muted': 'light-dark(#e3edf9, #172d4a)',
  '--color-text-accent': 'light-dark(#244a7d, #8cc0ff)',
  '--color-icon-accent': 'light-dark(#2c568f, #8cc0ff)',
  '--color-on-info-muted': 'light-dark(#1c4377, #9cc8ff)',
  '--color-info-muted': 'light-dark(#e3edf9, #172d4a)',
  '--color-overlay-hover': 'light-dark(#0f1c2e0a, #9bc4ff12)',
  '--color-overlay-pressed': 'light-dark(#0f1c2e14, #9bc4ff1e)',
  '--color-skeleton': 'light-dark(#dce5f0, #1e2e46)',
  '--color-track': 'var(--color-skeleton)',
  '--text-heading-1-size': '1.75rem',
  '--text-heading-1-weight': '700',
  '--text-heading-1-leading': '1.22',
  '--text-heading-2-size': '1.0625rem',
  '--text-heading-2-weight': '600',
  '--text-heading-2-leading': '1.35',
  '--text-heading-3-size': '0.9375rem',
  '--text-heading-3-weight': '600',
  '--text-heading-3-leading': '1.4',
  '--text-display-3-size': '1.875rem',
  '--text-display-3-leading': '1.15',
} as const;

export const qsystemTheme = defineTheme({
  name: 'qsystem',
  extends: stoneTheme,
  palette: qsystemPalette,
  typography: {
    scale: { base: 14, ratio: 1.2 },
    body: {
      family: 'IBM Plex Sans',
      fallbacks: 'system-ui, sans-serif',
    },
    heading: {
      family: 'Be Vietnam Pro',
      fallbacks: '"IBM Plex Sans", system-ui, sans-serif',
      weight: 'semibold',
      weights: { 1: 'bold', 2: 'semibold', 3: 'semibold', 4: 'semibold' },
    },
    code: {
      family: 'IBM Plex Mono',
      fallbacks: 'ui-monospace, monospace',
    },
  },
  adaptations: {
    rules: [
      {
        when: { pointer: 'coarse', width: { below: 'lg' } },
        value: {
          tokens: FONT_TOKENS,
        },
      },
    ],
  },
  radius: { base: 4, multiplier: 1 },
  motion: {
    fast: 125,
    medium: 280,
    slow: 640,
    ratio: 0.75,
    character: 'crisp',
  },
  tokens: {
    ...FONT_TOKENS,
    ...SAPPHIRE_ENTERPRISE_TOKENS,
  },
  components: {
    button: {
      base: {
        borderRadius: 'var(--radius-element)',
      },
    },
    card: {
      base: {
        borderRadius: 'var(--radius-container)',
      },
    },
  },
});
