'use client';

import * as React from 'react';

export type Theme = 'dark' | 'light';
export type ThemePreference = Theme | 'system';

export const THEME_STORAGE_KEY = 'qsystem-theme';

function resolveSystemTheme(): Theme {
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

export function readStoredTheme(): Theme {
  const pref = readStoredPreference();
  return pref === 'system' ? resolveSystemTheme() : pref;
}

function syncColorSchemeMeta(preference: ThemePreference, resolvedTheme: Theme) {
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

function applyTheme(theme: Theme, preference: ThemePreference = theme) {
  document.documentElement.dataset.theme = theme;
  syncColorSchemeMeta(preference, theme);
}

interface ThemeContextValue {
  theme: Theme;
  preference: ThemePreference;
  setTheme: (theme: Theme) => void;
  setPreference: (preference: ThemePreference) => void;
  resetToSystem: () => void;
  toggle: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // localStorage is the source of truth, not `data-theme`: React regenerates
  // the tree on a hydration mismatch and re-applies the SSR attribute, so
  // reading it back would silently return the server's "dark".
  const [preference, setPreferenceState] = React.useState<ThemePreference>('dark');
  const [theme, setThemeState] = React.useState<Theme>('dark');

  React.useEffect(() => {
    const pref = readStoredPreference();
    const resolved = pref === 'system' ? resolveSystemTheme() : pref;
    setPreferenceState(pref);
    setThemeState(resolved);
    applyTheme(resolved, pref);
  }, []);

  // Sync across open browser tabs via the `storage` event and OS scheme changes when set to `system`.
  React.useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
      const pref = readStoredPreference();
      const resolved = pref === 'system' ? resolveSystemTheme() : pref;
      setPreferenceState(pref);
      setThemeState(resolved);
      applyTheme(resolved, pref);
    };
    window.addEventListener('storage', onStorage);

    const mql =
      preference === 'system' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;
    const onSystemChange = () => {
      const resolved = resolveSystemTheme();
      setThemeState(resolved);
      applyTheme(resolved, 'system');
    };
    mql?.addEventListener?.('change', onSystemChange);

    return () => {
      window.removeEventListener('storage', onStorage);
      mql?.removeEventListener?.('change', onSystemChange);
    };
  }, [preference]);

  // <html> belongs to React, and a hydration mismatch makes it re-apply the
  // attributes it rendered on the server — silently undoing the saved theme.
  React.useEffect(() => {
    if (document.documentElement.dataset.theme !== theme) {
      applyTheme(theme, preference);
    }
  });

  React.useEffect(() => {
    if (process.env.NODE_ENV === 'test') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      if (root.dataset.theme !== theme) root.dataset.theme = theme;
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [theme]);

  const setPreference = React.useCallback((next: ThemePreference) => {
    const resolved = next === 'system' ? resolveSystemTheme() : next;
    setPreferenceState(next);
    setThemeState(resolved);
    applyTheme(resolved, next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* private mode: theme just will not persist */
    }
  }, []);

  const setTheme = React.useCallback((next: Theme) => {
    setPreference(next);
  }, [setPreference]);

  const resetToSystem = React.useCallback(() => {
    setPreference('system');
  }, [setPreference]);

  const toggle = React.useCallback(() => setTheme(theme === 'dark' ? 'light' : 'dark'), [setTheme, theme]);

  const value = React.useMemo(
    () => ({ theme, preference, setTheme, setPreference, resetToSystem, toggle }),
    [theme, preference, setTheme, setPreference, resetToSystem, toggle],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

export function useOptionalTheme(): ThemeContextValue | null {
  return React.useContext(ThemeContext);
}
