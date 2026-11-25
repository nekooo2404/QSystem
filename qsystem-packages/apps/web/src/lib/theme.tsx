'use client';

import * as React from 'react';
import { Theme as AstryxTheme } from '@astryxdesign/core/theme';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { themes as presetThemes, type ThemeSlug } from '../astryx-themes';
import { qsystemTheme } from '../themes/qsystem.js';
import '../themes/qsystem.css';
import { viMessages } from './astryx-vi';

export type ThemeMode = 'dark' | 'light';
/** Backward-compatible alias for `ThemeMode`. */
export type Theme = ThemeMode;
export type ThemePreference = ThemeMode | 'system';
export type ThemePresetSlug = 'qsystem' | ThemeSlug;

export const THEME_STORAGE_KEY = 'qsystem-theme';
export const THEME_PRESET_STORAGE_KEY = 'qsystem-theme-preset';

const THEME_REGISTRY = {
  qsystem: qsystemTheme,
  ...presetThemes,
} as const;

const ASTRYX_MESSAGES = {
  'vi-VN': viMessages,
} as const;

function resolveSystemTheme(): ThemeMode {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export function readStoredPreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
    return 'dark';
  } catch {
    return 'dark';
  }
}

export function readStoredTheme(): ThemeMode {
  const pref = readStoredPreference();
  return pref === 'system' ? resolveSystemTheme() : pref;
}

export function readStoredPreset(): ThemePresetSlug {
  try {
    const raw = localStorage.getItem(THEME_PRESET_STORAGE_KEY);
    if (raw === 'qsystem' || raw === 'stone' || raw === 'neutral') return raw;
    return 'qsystem';
  } catch {
    return 'qsystem';
  }
}

function syncColorSchemeMeta(preference: ThemePreference, resolvedTheme: ThemeMode) {
  if (typeof document === 'undefined') return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.appendChild(meta);
  }
  if (meta) {
    meta.content = preference === 'system' ? 'light dark' : resolvedTheme;
  }
}

function applyTheme(
  theme: ThemeMode,
  preference: ThemePreference = theme,
  preset: ThemePresetSlug = 'qsystem',
) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.astryxTheme = preset;
  syncColorSchemeMeta(preference, theme);
}

interface ThemeContextValue {
  theme: ThemeMode;
  preference: ThemePreference;
  preset: ThemePresetSlug;
  setTheme: (theme: ThemeMode) => void;
  setPreference: (preference: ThemePreference) => void;
  setPreset: (preset: ThemePresetSlug) => void;
  resetToSystem: () => void;
  toggle: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Initial SSR and hydration pass must match the server's default markup;
  // `useIsomorphicLayoutEffect` reconciles `localStorage` synchronously before paint.
  const [preference, setPreferenceState] = React.useState<ThemePreference>('dark');
  const [theme, setThemeState] = React.useState<ThemeMode>('dark');
  const [preset, setPresetState] = React.useState<ThemePresetSlug>('qsystem');

  useIsomorphicLayoutEffect(() => {
    const pref = readStoredPreference();
    const resolved = pref === 'system' ? resolveSystemTheme() : pref;
    const storedPreset = readStoredPreset();
    setPreferenceState(pref);
    setThemeState(resolved);
    setPresetState(storedPreset);
    applyTheme(resolved, pref, storedPreset);
  }, []);

  // Sync across open browser tabs via the `storage` event and OS scheme changes when set to `system`.
  React.useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (
        event.key !== null &&
        event.key !== THEME_STORAGE_KEY &&
        event.key !== THEME_PRESET_STORAGE_KEY
      ) {
        return;
      }
      const pref = readStoredPreference();
      const resolved = pref === 'system' ? resolveSystemTheme() : pref;
      const nextPreset = readStoredPreset();
      setPreferenceState(pref);
      setThemeState(resolved);
      setPresetState(nextPreset);
      applyTheme(resolved, pref, nextPreset);
    };
    window.addEventListener('storage', onStorage);

    const mql =
      preference === 'system' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;
    const onSystemChange = () => {
      const resolved = resolveSystemTheme();
      setThemeState(resolved);
      applyTheme(resolved, 'system', preset);
    };
    mql?.addEventListener?.('change', onSystemChange);

    return () => {
      window.removeEventListener('storage', onStorage);
      mql?.removeEventListener?.('change', onSystemChange);
    };
  }, [preference, preset]);

  // <html> belongs to React, and a hydration mismatch makes it re-apply the
  // attributes it rendered on the server — silently undoing the saved theme.
  useIsomorphicLayoutEffect(() => {
    if (
      document.documentElement.dataset.theme !== theme ||
      document.documentElement.dataset.astryxTheme !== preset
    ) {
      applyTheme(theme, preference, preset);
    }
  });

  React.useEffect(() => {
    if (process.env.NODE_ENV === 'test') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      if (root.dataset.theme !== theme) root.dataset.theme = theme;
      if (root.dataset.astryxTheme !== preset) root.dataset.astryxTheme = preset;
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-astryx-theme'] });
    return () => observer.disconnect();
  }, [theme, preset]);

  const setPreference = React.useCallback(
    (next: ThemePreference) => {
      const resolved = next === 'system' ? resolveSystemTheme() : next;
      setPreferenceState(next);
      setThemeState(resolved);
      applyTheme(resolved, next, preset);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        /* private mode: theme just will not persist */
      }
    },
    [preset],
  );

  const setTheme = React.useCallback(
    (next: ThemeMode) => {
      setPreference(next);
    },
    [setPreference],
  );

  const setPreset = React.useCallback(
    (next: ThemePresetSlug) => {
      setPresetState(next);
      applyTheme(theme, preference, next);
      try {
        localStorage.setItem(THEME_PRESET_STORAGE_KEY, next);
      } catch {
        /* private mode: preset just will not persist */
      }
    },
    [theme, preference],
  );

  const resetToSystem = React.useCallback(() => {
    setPreference('system');
  }, [setPreference]);

  const toggle = React.useCallback(
    () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    [setTheme, theme],
  );

  const value = React.useMemo(
    () => ({ theme, preference, preset, setTheme, setPreference, setPreset, resetToSystem, toggle }),
    [theme, preference, preset, setTheme, setPreference, setPreset, resetToSystem, toggle],
  );

  const activeTheme = THEME_REGISTRY[preset];

  return (
    <ThemeContext.Provider value={value}>
      <InternationalizationProvider locale="vi-VN" messages={ASTRYX_MESSAGES}>
        <AstryxTheme theme={activeTheme} mode={theme}>
          {children}
        </AstryxTheme>
      </InternationalizationProvider>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

export function useOptionalTheme(): ThemeContextValue | null {
  return React.useContext(ThemeContext);
}
