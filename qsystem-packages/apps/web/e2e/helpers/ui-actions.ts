import { expect, type Locator, type Page } from '@playwright/test';

export type ThemeMode = 'dark' | 'light';
export type ThemePreference = ThemeMode | 'system';
export type ThemePreset = 'qsystem' | 'stone' | 'neutral';

export const THEME_STORAGE_KEY = 'qsystem-theme';
export const THEME_PRESET_STORAGE_KEY = 'qsystem-theme-preset';

export const FORBIDDEN_RAW_ENUMS =
  /\b(DIRECTOR|MANAGER|EMPLOYEE|4W|PENDING|ANNOUNCEMENT|SHARING|KUDOS|QUESTION)\b/;

export const FORBIDDEN_ENGLISH_CHROME =
  /(?:\b(?:Skip to content|Open navigation|Close navigation|Close dialog|No options|Previous page|Next page|Clear selection)\b|\bSelect\.\.\.(?!\w))/;

export interface ErrorCollectorOptions {
  allowConsolePatterns?: RegExp[];
  allowServerErrorUrls?: RegExp[];
}

export interface ErrorCollector {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: string[];
  assertNoRuntimeErrors: () => void;
}

export interface MeasuredThemeState {
  dataTheme: string | null;
  dataAstryxTheme: string | null;
  bodyBg: string;
  bodyColor: string;
  bodyBgLuminance: number;
  bodyColorLuminance: number;
  overflow: number;
}

function linearizeChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/**
 * Computes WCAG relative luminance (0 = black, 1 = white) from a computed
 * `rgb(...)` or `rgba(...)` CSS color string.
 */
export function computeRelativeLuminance(cssColor: string): number {
  const match = cssColor.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (!match) {
    throw new Error(`Unsupported computed CSS color for luminance: "${cssColor}"`);
  }
  const r = linearizeChannel(Number(match[1]));
  const g = linearizeChannel(Number(match[2]));
  const b = linearizeChannel(Number(match[3]));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function assertDistinctThemeLuminance(darkBg: string, lightBg: string, label = 'body'): void {
  const darkLum = computeRelativeLuminance(darkBg);
  const lightLum = computeRelativeLuminance(lightBg);
  expect(
    lightLum,
    `Expected ${label} light background (${lightBg}, L=${lightLum.toFixed(4)}) to be brighter than dark background (${darkBg}, L=${darkLum.toFixed(4)})`,
  ).toBeGreaterThan(darkLum);
}

export async function readThemeState(page: Page): Promise<MeasuredThemeState> {
  const raw = await page.evaluate(() => {
    const bodyStyle = getComputedStyle(document.body);
    return {
      dataTheme: document.documentElement.getAttribute('data-theme'),
      dataAstryxTheme: document.documentElement.getAttribute('data-astryx-theme'),
      bodyBg: bodyStyle.backgroundColor,
      bodyColor: bodyStyle.color,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  return {
    ...raw,
    bodyBgLuminance: computeRelativeLuminance(raw.bodyBg),
    bodyColorLuminance: computeRelativeLuminance(raw.bodyColor),
  };
}

export function attachErrorCollectors(page: Page, options: ErrorCollectorOptions = {}): ErrorCollector {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (options.allowConsolePatterns?.some((re) => re.test(text))) return;
    consoleErrors.push(text);
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message || String(err));
  });

  page.on('response', (res) => {
    const status = res.status();
    if (status < 500) return;
    const url = res.url();
    if (!url.includes('/api/')) return;
    if (options.allowServerErrorUrls?.some((re) => re.test(url))) return;
    serverErrors.push(`${status} ${res.request().method()} ${url}`);
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    assertNoRuntimeErrors() {
      expect(pageErrors, `Unexpected pageerror(s): ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Unexpected console.error(s): ${consoleErrors.join(' | ')}`).toEqual([]);
      expect(serverErrors, `Unexpected 5xx API response(s): ${serverErrors.join(' | ')}`).toEqual([]);
    },
  };
}

export async function waitForShellReady(page: Page): Promise<void> {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

export async function seedTheme(
  page: Page,
  theme: ThemeMode,
  preset: ThemePreset = 'qsystem',
): Promise<void> {
  await page.addInitScript(
    ({ modeValue, presetValue, modeKey, presetKey }) => {
      window.localStorage.setItem(modeKey, modeValue);
      window.localStorage.setItem(presetKey, presetValue);
    },
    {
      modeValue: theme,
      presetValue: preset,
      modeKey: THEME_STORAGE_KEY,
      presetKey: THEME_PRESET_STORAGE_KEY,
    },
  );
}

/**
 * Switches color theme using the current route's real controls where available
 * (`/login` theme buttons or `/account` "Chế độ màu" radiogroup), and otherwise
 * dispatches a StorageEvent so `ThemeProvider` updates cleanly in-place.
 */
export async function setTheme(page: Page, theme: ThemeMode): Promise<void> {
  const current = await page.locator('html').getAttribute('data-theme');
  const storedBefore = await page.evaluate((k) => window.localStorage.getItem(k), THEME_STORAGE_KEY);
  if (current === theme && storedBefore === theme) return;

  const loginLightBtn = page.getByRole('button', { name: 'Chuyển giao diện sáng' });
  const loginDarkBtn = page.getByRole('button', { name: 'Chuyển giao diện tối' });
  const accountColorGroup = page.getByRole('radiogroup', { name: 'Chế độ màu' });

  if ((await loginLightBtn.count()) > 0 && (await loginDarkBtn.count()) > 0) {
    await (theme === 'light' ? loginLightBtn : loginDarkBtn).click();
  } else if ((await accountColorGroup.count()) > 0 && (await accountColorGroup.isVisible())) {
    const radioLabel = theme === 'light' ? 'Sáng' : 'Tối';
    await accountColorGroup.getByRole('radio', { name: radioLabel, exact: true }).click();
  } else {
    await page.evaluate(
      ({ value, key }) => {
        window.localStorage.setItem(key, value);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
      },
      { value: theme, key: THEME_STORAGE_KEY },
    );
  }

  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  const storedAfter = await page.evaluate((k) => window.localStorage.getItem(k), THEME_STORAGE_KEY);
  expect(storedAfter).toBe(theme);
}

export async function switchThemeOnAccount(page: Page, preference: ThemePreference): Promise<void> {
  const colorGroup = page.getByRole('radiogroup', { name: 'Chế độ màu' });
  await expect(colorGroup).toBeVisible();
  const radioName =
    preference === 'light' ? 'Sáng' : preference === 'dark' ? 'Tối' : 'Theo hệ thống';
  const radio = colorGroup.getByRole('radio', { name: radioName, exact: true });
  const wasChecked = (await radio.getAttribute('aria-checked')) === 'true';
  if (!wasChecked) {
    await radio.click();
    await expect(radio).toHaveAttribute('aria-checked', 'true');
  }

  if (preference !== 'system') {
    await expect(page.locator('html')).toHaveAttribute('data-theme', preference);
  }
  if (!wasChecked) {
    const stored = await page.evaluate((k) => window.localStorage.getItem(k), THEME_STORAGE_KEY);
    expect(stored).toBe(preference);
  }
}

export async function switchPresetOnAccount(page: Page, preset: ThemePreset): Promise<void> {
  const presetGroup = page.getByRole('radiogroup', { name: 'Chủ đề Astryx' });
  await expect(presetGroup).toBeVisible();
  const radioName = preset === 'qsystem' ? /^QSystem/ : preset === 'stone' ? /^Stone/ : /^Neutral/;
  const radio = presetGroup.getByRole('radio', { name: radioName });
  await radio.click();
  await expect(radio).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-astryx-theme', preset);
  const stored = await page.evaluate((k) => window.localStorage.getItem(k), THEME_PRESET_STORAGE_KEY);
  expect(stored).toBe(preset);
}

export async function selectCustomOption(
  page: Page,
  comboboxLocator: Locator,
  optionName: string | RegExp,
): Promise<void> {
  await expect(comboboxLocator).toBeVisible();
  await comboboxLocator.click();

  const controlsId = await comboboxLocator.getAttribute('aria-controls');
  const listbox = controlsId ? page.locator(`#${controlsId}`) : page.getByRole('listbox').last();
  await expect(listbox).toBeVisible();

  const option = listbox.getByRole('option', {
    name: optionName,
    exact: typeof optionName === 'string',
  });
  await expect(option.first()).toBeVisible();
  const selectedText = ((await option.first().textContent()) ?? '').trim();
  await option.first().click();

  await expect(listbox).toBeHidden();
  await expect(comboboxLocator).toContainText(optionName);
  if (typeof optionName !== 'string' && !selectedText) {
    await expect(comboboxLocator).not.toBeEmpty();
  }
}

export async function expectDetailDrawer(page: Page, title: string | RegExp): Promise<Locator> {
  const width = page.viewportSize()?.width ?? 1440;
  const expectedRole = width >= 1280 ? 'region' : 'dialog';
  const closeName = width >= 1280 ? 'Đóng chi tiết' : 'Đóng';
  const drawer = page
    .getByRole(expectedRole, { name: title })
    .filter({ has: page.getByRole('button', { name: closeName, exact: true }) })
    .last();
  await expect(drawer).toBeVisible();
  return drawer;
}

export function getAppAlert(root: Page | Locator): Locator {
  return root.locator(
    '[role="alert"]:not(#__next-route-announcer__):not([data-astryx-live-region]):not([data-astryx-modal-live-region])',
  );
}
