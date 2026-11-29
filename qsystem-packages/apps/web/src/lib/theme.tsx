'use client';

import * as React from 'react';
import { Theme as AstryxTheme } from '@astryxdesign/core/theme';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { themes as presetThemes, type ThemeSlug } from '../astryx-themes';
import { qsystemTheme } from '../themes/qsystem.js';
import '../themes/qsystem.css';
import { viMessages } from './astryx-vi';

import {
  THEME_PRESET_STORAGE_KEY,
  THEME_RESOLVED_COOKIE,
  THEME_STORAGE_KEY,
  type Theme,
  type ThemeMode,
  type ThemePreference,
  type ThemePresetSlug,
} from './theme-constants';

export {
  THEME_PRESET_STORAGE_KEY,
  THEME_RESOLVED_COOKIE,
  THEME_STORAGE_KEY,
  type Theme,
  type ThemeMode,
  type ThemePreference,
  type ThemePresetSlug,
};

function writeThemeCookie(name: string, value: string) {
  if (typeof document === 'undefined') return;
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax${secure}`;
}

function writeThemeCookies(preference: ThemePreference, resolved: ThemeMode, preset: ThemePresetSlug) {
  writeThemeCookie(THEME_STORAGE_KEY, preference);
  writeThemeCookie(THEME_RESOLVED_COOKIE, resolved);
  writeThemeCookie(THEME_PRESET_STORAGE_KEY, preset);
}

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

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialPreference?: ThemePreference;
  initialTheme?: ThemeMode;
  initialPreset?: ThemePresetSlug;
}

export function ThemeProvider({
  children,
  initialPreference = 'dark',
  initialTheme = 'dark',
  initialPreset = 'qsystem',
}: ThemeProviderProps) {
  // Server passes cookie-derived initial values so SSR first paint matches the user's
  // saved theme & preset immediately on F5; `useIsomorphicLayoutEffect` reconciles `localStorage`.
  const [preference, setPreferenceState] = React.useState<ThemePreference>(initialPreference);
  const [theme, setThemeState] = React.useState<ThemeMode>(initialTheme);
  const [preset, setPresetState] = React.useState<ThemePresetSlug>(initialPreset);
  const themeRef = React.useRef<ThemeMode>(theme);
  const presetRef = React.useRef<ThemePresetSlug>(preset);

  const syncThemeDom = React.useCallback(
    (nextTheme: ThemeMode, nextPref: ThemePreference, nextPreset: ThemePresetSlug) => {
      themeRef.current = nextTheme;
      presetRef.current = nextPreset;
      applyTheme(nextTheme, nextPref, nextPreset);
    },
    [],
  );

  useIsomorphicLayoutEffect(() => {
    const pref = readStoredPreference();
    const resolved = pref === 'system' ? resolveSystemTheme() : pref;
    const storedPreset = readStoredPreset();
    setPreferenceState(pref);
    setThemeState(resolved);
    setPresetState(storedPreset);
    syncThemeDom(resolved, pref, storedPreset);
    writeThemeCookies(pref, resolved, storedPreset);
  }, [syncThemeDom]);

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
      syncThemeDom(resolved, pref, nextPreset);
      writeThemeCookies(pref, resolved, nextPreset);
    };
    window.addEventListener('storage', onStorage);

    const mql =
      preference === 'system' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;
    const onSystemChange = () => {
      const resolved = resolveSystemTheme();
      setThemeState(resolved);
      syncThemeDom(resolved, 'system', preset);
      writeThemeCookies('system', resolved, preset);
    };
    mql?.addEventListener?.('change', onSystemChange);

    return () => {
      window.removeEventListener('storage', onStorage);
      mql?.removeEventListener?.('change', onSystemChange);
    };
  }, [preference, preset, syncThemeDom]);

  // <html> belongs to React, and a hydration mismatch makes it re-apply the
  // attributes it rendered on the server — silently undoing the saved theme.
  useIsomorphicLayoutEffect(() => {
    if (
      document.documentElement.dataset.theme !== theme ||
      document.documentElement.dataset.astryxTheme !== preset
    ) {
      syncThemeDom(theme, preference, preset);
    }
  });

  React.useEffect(() => {
    if (process.env.NODE_ENV === 'test') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      if (root.dataset.theme !== themeRef.current) root.dataset.theme = themeRef.current;
      if (root.dataset.astryxTheme !== presetRef.current) root.dataset.astryxTheme = presetRef.current;
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-astryx-theme'] });
    return () => observer.disconnect();
  }, []);

  const setPreference = React.useCallback(
    (next: ThemePreference) => {
      const resolved = next === 'system' ? resolveSystemTheme() : next;
      setPreferenceState(next);
      setThemeState(resolved);
      syncThemeDom(resolved, next, preset);
      writeThemeCookies(next, resolved, preset);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        /* private mode: theme just will not persist */
      }
    },
    [preset, syncThemeDom],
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
      syncThemeDom(theme, preference, next);
      writeThemeCookies(preference, theme, next);
      try {
        localStorage.setItem(THEME_PRESET_STORAGE_KEY, next);
      } catch {
        /* private mode: preset just will not persist */
      }
    },
    [theme, preference, syncThemeDom],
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
