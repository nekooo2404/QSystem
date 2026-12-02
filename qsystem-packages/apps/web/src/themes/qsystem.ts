import { defineTheme } from '@astryxdesign/core/theme';
import { themePalette } from '@astryxdesign/core/palette';
import { stoneTheme } from '@astryxdesign/theme-stone/built';

/**
 * QSystem Apple Minimalist Editorial theme extending `@astryxdesign/theme-stone`.
 *
 * Combines Apple interface restraint (optical typography, hairline borders,
 * critically-damped spring motion, calm hierarchy) with Utilitarian Minimalism
 * (warm monochrome bone/carbon surfaces, ink-on-paper primary CTAs, zero gradients,
 * and muted editorial pastels reserved strictly for semantic status).
 *
 * Pre-compiled via `npm run theme:build` into `qsystem.{js,css,d.ts}`.
 */
const qsystemPalette = themePalette({
  accent: '#181817',
  neutral: '#787570',
  success: '#346538',
  warning: '#956400',
  danger: '#9F2F2D',
  info: '#1F6C9F',
  vibrancy: 22,
  recipe: 'astryx-oklch-v2',
});

const FONT_TOKENS = {
  '--font-family-heading': 'var(--qs-font-display, "Be Vietnam Pro", system-ui, sans-serif)',
  '--font-family-body': 'var(--qs-font-sans, "IBM Plex Sans", system-ui, sans-serif)',
  '--font-family-code': 'var(--qs-font-mono, "IBM Plex Mono", ui-monospace, monospace)',
} as const;

/**
 * Warm Monochrome Editorial surface ramp + muted spot pastels (light-dark pairs).
 *
 * Light ramp (Warm Paper / Bone):
 * - Body canvas:  #F7F6F3
 * - Card/Surface: #FFFFFF
 * - Muted/Raised: #F0EEEA
 * - Borders:      #E5E3DD / #D2CFC7
 * - Ink / CTA:    #111111 on #FFFFFF
 *
 * Dark ramp (Apple Warm Carbon — zero blue cast, never pure #000000):
 * - Body canvas:  #111110
 * - Card/Surface: #181816
 * - Muted/Raised: #21211E
 * - Borders:      #2B2B27 / #3D3C37
 * - Ink / CTA:    #F2F1ED on #111110
 */
const APPLE_MINIMALIST_TOKENS = {
  '--color-background-body': 'light-dark(#F7F6F3, #111110)',
  '--color-background-card': 'light-dark(#FFFFFF, #181816)',
  '--color-background-surface': 'light-dark(#FFFFFF, #181816)',
  '--color-background-muted': 'light-dark(#F0EEEA, #21211E)',
  '--color-background-popover': 'light-dark(#FFFFFF, #1C1C1A)',
  '--color-border': 'light-dark(#E5E3DD, #2B2B27)',
  '--color-border-emphasized': 'light-dark(#D2CFC7, #3D3C37)',
  '--color-text-primary': 'light-dark(#111111, #F2F1ED)',
  '--color-text-secondary': 'light-dark(#666560, #9A9891)',
  '--color-text-disabled': 'light-dark(#9B9992, #62605A)',
  '--color-icon-primary': 'light-dark(#111111, #F2F1ED)',
  '--color-icon-secondary': 'light-dark(#666560, #9A9891)',
  '--color-accent': 'light-dark(#111111, #F2F1ED)',
  '--color-on-accent': 'light-dark(#FFFFFF, #111110)',
  '--color-accent-muted': 'light-dark(#ECEAE4, #262622)',
  '--color-text-accent': 'light-dark(#111111, #F2F1ED)',
  '--color-icon-accent': 'light-dark(#111111, #F2F1ED)',
  '--color-info-muted': 'light-dark(#E1F3FE, #192630)',
  '--color-on-info-muted': 'light-dark(#1F6C9F, #8EC5E8)',
  '--color-border-info': 'light-dark(#C5E2F5, #284054)',
  '--color-background-green': 'light-dark(#EDF3EC, #1A261C)',
  '--color-border-green': 'light-dark(#CFE0CC, #2B422E)',
  '--color-icon-green': 'light-dark(#346538, #8BC490)',
  '--color-background-yellow': 'light-dark(#FBF3DB, #2A2314)',
  '--color-border-yellow': 'light-dark(#EAD8A4, #473A1E)',
  '--color-icon-yellow': 'light-dark(#956400, #E3BF6B)',
  '--color-background-red': 'light-dark(#FDEBEC, #2C1B1C)',
  '--color-border-red': 'light-dark(#F2C6C9, #4E2C2E)',
  '--color-icon-red': 'light-dark(#9F2F2D, #E69594)',
  '--color-overlay-hover': 'light-dark(#11111108, #ffffff0d)',
  '--color-overlay-pressed': 'light-dark(#11111112, #ffffff18)',
  '--color-skeleton': 'light-dark(#E9E7E1, #262623)',
  '--color-track': 'var(--color-skeleton)',
  '--radius-inner': '4px',
  '--radius-element': '6px',
  '--radius-container': '10px',
  '--ease-standard': 'cubic-bezier(0.16, 1, 0.3, 1)',
  '--text-heading-1-size': '1.75rem',
  '--text-heading-1-weight': '600',
  '--text-heading-1-leading': '1.14',
  '--text-heading-2-size': '1.0625rem',
  '--text-heading-2-weight': '600',
  '--text-heading-2-leading': '1.26',
  '--text-heading-3-size': '0.9375rem',
  '--text-heading-3-weight': '600',
  '--text-heading-3-leading': '1.34',
  '--text-display-3-size': '1.875rem',
  '--text-display-3-leading': '1.1',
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
      weights: { 1: 'semibold', 2: 'semibold', 3: 'semibold', 4: 'semibold' },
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
    fast: 120,
    medium: 240,
    slow: 480,
    ratio: 0.75,
    character: 'crisp',
  },
  tokens: {
    ...FONT_TOKENS,
    ...APPLE_MINIMALIST_TOKENS,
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
