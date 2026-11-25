import { defineTheme } from '@astryxdesign/core/theme';
import { themePalette } from '@astryxdesign/core/palette';
import { stoneTheme } from '@astryxdesign/theme-stone/built';

/**
 * QSystem brand theme extending `@astryxdesign/theme-stone`.
 *
 * Uses a single coherent `themePalette()` (`astryx-oklch-v2`) seeded from QTS
 * Sapphire-Navy `#2C568F` so `--color-accent`, `--color-on-accent`, focus
 * rings, muted accents, surfaces, and semantic status tokens stay WCAG AA
 * compliant in both light and dark modes. Pre-compiled via `npm run theme:build`
 * into `qsystem.{js,css,d.ts}` (`__built: true`) for SSR first-paint styling.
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
      weights: { 1: 'semibold', 2: 'semibold', 3: 'bold', 4: 'bold' },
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
    '--color-track': 'var(--color-skeleton)',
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
