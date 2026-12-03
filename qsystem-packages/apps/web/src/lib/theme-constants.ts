export type ThemeMode = 'dark' | 'light';
/** Backward-compatible alias for `ThemeMode`. */
export type Theme = ThemeMode;
export type ThemePreference = ThemeMode | 'system';
export type ThemePresetSlug = 'qsystem' | 'stone' | 'neutral';
export type TextScalePreference = 'compact' | 'normal' | 'large' | 'xlarge';

export const THEME_STORAGE_KEY = 'qsystem-theme';
export const THEME_RESOLVED_COOKIE = 'qsystem-theme-resolved';
export const THEME_PRESET_STORAGE_KEY = 'qsystem-theme-preset';
export const TEXT_SCALE_STORAGE_KEY = 'qsystem-text-scale';

export function parseThemePreference(raw: string | undefined): ThemePreference {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'light';
}

export function parseThemeMode(raw: string | undefined, fallback: ThemeMode): ThemeMode {
  return raw === 'light' || raw === 'dark' ? raw : fallback;
}

export function parseThemePreset(raw: string | undefined): ThemePresetSlug {
  return raw === 'qsystem' || raw === 'stone' || raw === 'neutral' ? raw : 'qsystem';
}

export function parseTextScale(raw: string | undefined): TextScalePreference {
  return raw === 'compact' || raw === 'normal' || raw === 'large' || raw === 'xlarge'
    ? raw
    : 'normal';
}
