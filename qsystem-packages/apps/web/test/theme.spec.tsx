import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLocale, useTranslator } from '@astryxdesign/core/i18n';
import { Breadcrumbs, BreadcrumbItem } from '@astryxdesign/core/Breadcrumbs';
import enMessages from '@astryxdesign/core/locales/en.json';
import {
  THEME_PRESET_STORAGE_KEY,
  THEME_STORAGE_KEY,
  ThemeProvider,
  useTheme,
} from '../src/lib/theme';
import { viMessages } from '../src/lib/astryx-vi';
import { qsystemTheme } from '../src/themes/qsystem.js';

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-astryx-theme');
  document.head.querySelector('meta[name="color-scheme"]')?.remove();
  vi.restoreAllMocks();
});

function Probe() {
  const { theme, preference, preset, setPreference, setPreset, toggle } = useTheme();
  const locale = useLocale();
  const t = useTranslator();
  return (
    <div>
      <button type="button" onClick={toggle}>
        {theme}
      </button>
      <span data-testid="pref">{preference}</span>
      <span data-testid="preset">{preset}</span>
      <span data-testid="locale">{locale}</span>
      <span data-testid="translated-cancel">{t('@astryx.alertDialog.cancel')}</span>
      <span data-testid="translated-toast-dismiss">{t('@astryx.toast.dismiss')}</span>
      <button type="button" onClick={() => setPreference('system')}>
        set-system
      </button>
      <button type="button" onClick={() => setPreset('stone')}>
        preset-stone
      </button>
      <button type="button" onClick={() => setPreset('neutral')}>
        preset-neutral
      </button>
      <button type="button" onClick={() => setPreset('qsystem')}>
        preset-qsystem
      </button>
      <Breadcrumbs>
        <BreadcrumbItem href="/">Trang chủ</BreadcrumbItem>
        <BreadcrumbItem isCurrent>Cài đặt</BreadcrumbItem>
      </Breadcrumbs>
    </div>
  );
}

describe('ThemeProvider', () => {
  it('lets the stored theme win over a stale SSR data-theme after mount', () => {
    // Everything a reload of a light-preferring user sees: the <head> script
    // paints light, then React re-applies the value it rendered on the server.
    localStorage.setItem('qsystem-theme', 'light');
    const { rerender } = render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: 'light' })).toHaveTextContent('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    // What React does on a hydration mismatch: re-write the root element with
    // the attributes it rendered on the server, after our effect has run.
    // jsdom has no MutationObserver here, so re-rendering must be enough by
    // itself — a theme that only survives an observer would still lose.
    act(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
    });
    rerender(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('defaults to light mode and qsystem built preset when nothing is stored, and persists every toggle', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(qsystemTheme.__built).toBe(true);
    expect(screen.getByTestId('pref')).toHaveTextContent('light');
    expect(screen.getByTestId('preset')).toHaveTextContent('qsystem');
    expect(screen.getByRole('button', { name: 'light' })).toHaveTextContent('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.astryxTheme).toBe('qsystem');
    expect(container.querySelector('[data-astryx-theme="qsystem"]')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'light' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    await user.click(screen.getByRole('button', { name: 'dark' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('syncs system preference with color-scheme meta, matchMedia changes, and cross-tab storage events', async () => {
    let matchesLight = false;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string): MediaQueryList => ({
        get matches() {
          return matchesLight;
        },
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener(_type: string, listener: EventListenerOrEventListenerObject) {
          if (typeof listener === 'function') listeners.add(listener as (e: MediaQueryListEvent) => void);
        },
        removeEventListener(_type: string, listener: EventListenerOrEventListenerObject) {
          if (typeof listener === 'function') listeners.delete(listener as (e: MediaQueryListEvent) => void);
        },
        dispatchEvent: () => false,
      }),
    );

    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'set-system' }));
    expect(screen.getByTestId('pref')).toHaveTextContent('system');
    expect(document.head.querySelector('meta[name="color-scheme"]')).toHaveAttribute(
      'content',
      'light dark',
    );
    expect(document.documentElement.dataset.theme).toBe('dark');

    act(() => {
      matchesLight = true;
      for (const listener of listeners) {
        listener({ matches: true, media: '(prefers-color-scheme: light)' } as MediaQueryListEvent);
      }
    });
    expect(screen.getByRole('button', { name: 'light' })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('light');

    act(() => {
      localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'dark' }));
    });
    expect(screen.getByTestId('pref')).toHaveTextContent('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    act(() => {
      localStorage.setItem(THEME_PRESET_STORAGE_KEY, 'neutral');
      window.dispatchEvent(
        new StorageEvent('storage', { key: THEME_PRESET_STORAGE_KEY, newValue: 'neutral' }),
      );
    });
    expect(screen.getByTestId('preset')).toHaveTextContent('neutral');
    expect(document.documentElement.dataset.astryxTheme).toBe('neutral');
  });

  it('persists preset switches across qsystem, stone, and neutral', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'preset-stone' }));
    expect(localStorage.getItem(THEME_PRESET_STORAGE_KEY)).toBe('stone');
    expect(screen.getByTestId('preset')).toHaveTextContent('stone');
    expect(document.documentElement.dataset.astryxTheme).toBe('stone');
    expect(container.querySelector('[data-astryx-theme="stone"]')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'preset-neutral' }));
    expect(localStorage.getItem(THEME_PRESET_STORAGE_KEY)).toBe('neutral');
    expect(screen.getByTestId('preset')).toHaveTextContent('neutral');
    expect(document.documentElement.dataset.astryxTheme).toBe('neutral');
    expect(container.querySelector('[data-astryx-theme="neutral"]')).toBeInTheDocument();
  });

  it('wraps children with vi-VN Astryx i18n catalog covering all core Astryx keys', () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('locale')).toHaveTextContent('vi-VN');
    expect(screen.getByTestId('translated-cancel')).toHaveTextContent('Hủy');
    expect(screen.getByTestId('translated-toast-dismiss')).toHaveTextContent('Bỏ qua thông báo');
    expect(screen.getByRole('navigation', { name: 'Đường dẫn' })).toBeInTheDocument();

    for (const key of Object.keys(enMessages)) {
      expect(viMessages).toHaveProperty(key);
    }
  });

  it('reconciles stored light and stone preset before paint without AstryxTheme clobbering', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    localStorage.setItem(THEME_PRESET_STORAGE_KEY, 'stone');
    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.setAttribute('data-astryx-theme', 'stone');

    const observedAttributes: Array<{ theme?: string; preset?: string }> = [];
    const observer = new MutationObserver(() => {
      observedAttributes.push({
        theme: document.documentElement.dataset.theme,
        preset: document.documentElement.dataset.astryxTheme,
      });
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-astryx-theme'],
    });

    const { container } = render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    observer.disconnect();

    expect(screen.getByTestId('pref')).toHaveTextContent('light');
    expect(screen.getByTestId('preset')).toHaveTextContent('stone');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.astryxTheme).toBe('stone');
    expect(container.querySelector('[data-astryx-theme="stone"][data-theme="light"]')).toBeInTheDocument();
  });

  it('compiles built qsystem.css without stoneTheme legacy font overrides and with coherent palette tokens', () => {
    const css = readFileSync(resolve(__dirname, '../src/themes/qsystem.css'), 'utf8');
    expect(css).not.toMatch(/Figtree|Montserrat|JetBrains Mono/i);
    expect(css).toContain('--font-family-heading: var(--qs-font-display, "Be Vietnam Pro"');
    expect(css).toContain('--font-family-body: var(--qs-font-sans, "IBM Plex Sans"');
    expect(css).toContain('--font-family-code: var(--qs-font-mono, "IBM Plex Mono"');
    expect(css).toContain('--color-accent: light-dark(#111111, #F2F1ED);');
    expect(css).toContain('--color-on-accent: light-dark(#FFFFFF, #111110);');
    expect(css).toContain('--color-skeleton: light-dark(#E9E7E1, #262623);');
    expect(css).toContain('--color-track: var(--color-skeleton);');
  });
});
