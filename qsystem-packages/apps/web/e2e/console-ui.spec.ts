import { expect, test, type Page } from '@playwright/test';
import {
  assertDistinctThemeLuminance,
  FORBIDDEN_ENGLISH_CHROME,
  FORBIDDEN_RAW_ENUMS,
  readThemeState,
  selectCustomOption,
  setTheme,
  switchPresetOnAccount,
  switchThemeOnAccount,
  waitForShellReady,
  type ThemeMode,
} from './helpers/ui-actions';

const E2E_EMAIL = process.env.E2E_EMAIL || 'e2e-director@qsystem.local';
const E2E_PASSWORD = process.env.E2E_PASSWORD || '';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 1024, height: 768 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

async function assertCleanLayoutAndTokens(
  page: Page,
  theme: ThemeMode,
  options: { isLogin?: boolean } = {},
): Promise<string> {
  const state = await readThemeState(page);
  expect(state.dataTheme).toBe(theme);
  expect(['qsystem', 'stone', 'neutral']).toContain(state.dataAstryxTheme);
  expect(state.overflow).toBeLessThanOrEqual(1);

  const visibleText = await page.evaluate(() => document.body.innerText || '');
  expect(visibleText).not.toMatch(FORBIDDEN_RAW_ENUMS);
  expect(visibleText).not.toMatch(FORBIDDEN_ENGLISH_CHROME);

  if (!options.isLogin) {
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
    const width = page.viewportSize()?.width ?? 1440;
    if (width >= 1024) {
      await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
    }
  }

  return state.bodyBg;
}

async function assertResponsiveDarkAndLight(
  page: Page,
  routeLabel: string,
  options: { isLogin?: boolean } = {},
): Promise<void> {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await setTheme(page, 'dark');
    const darkBg = await assertCleanLayoutAndTokens(page, 'dark', options);

    await setTheme(page, 'light');
    const lightBg = await assertCleanLayoutAndTokens(page, 'light', options);

    assertDistinctThemeLuminance(darkBg, lightBg, `${routeLabel} @ ${vp.name}`);
  }
}

test.describe('QSystem Console Responsive Dark/Light & Live Persistence E2E', () => {
  test.beforeAll(() => {
    if (!E2E_PASSWORD) {
      throw new Error('E2E_PASSWORD env var must be set before running Playwright E2E');
    }
  });

  test('login screen meets dark/light tokens and responsive geometry without overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/login');
    await waitForShellReady(page);
    await expect(page.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible();

    await assertResponsiveDarkAndLight(page, '/login', { isLogin: true });

    expect(pageErrors).toEqual([]);
  });

  test('full authenticated flow: login -> QTask persistence -> /setting theme/preset -> QHRM create user -> Ctrl+K -> files -> notifications -> QSocial', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await waitForShellReady(page);
    await setTheme(page, 'dark');

    await page.getByLabel(/Email công việc/).fill(E2E_EMAIL);
    await page.getByRole('group', { name: 'Mật khẩu' }).locator('input').fill(E2E_PASSWORD);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

    await page.waitForURL((url) => url.pathname === '/');
    await waitForShellReady(page);
    await expect(page.getByRole('button', { name: 'Giao việc', exact: true })).toBeVisible();

    // 1. Create QTask & confirm Postgres persistence across full reload (including refresh cookie)
    const runSuffix = Date.now().toString().slice(-6);
    const taskTitle = `E2E Task ${runSuffix}`;
    await page.getByRole('button', { name: 'Giao việc', exact: true }).click();
    const taskDialog = page.getByRole('dialog', { name: 'Giao việc mới' });
    await expect(taskDialog).toBeVisible();

    await taskDialog.getByLabel(/Tên công việc/).fill(taskTitle);
    await selectCustomOption(page, taskDialog.getByRole('combobox', { name: 'Người phụ trách' }), /.+/);
    await taskDialog.getByLabel('Ngày đến hạn').fill('20/11/2026');
    await taskDialog.getByRole('button', { name: 'Giao việc' }).click();
    await expect(taskDialog).toBeHidden();
    await expect(page.getByText(taskTitle).first()).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForShellReady(page);
    await expect(page.getByText(taskTitle).first()).toBeVisible();

    await assertResponsiveDarkAndLight(page, 'QTask /');

    // 2. Verify /setting color mode & Astryx preset switching
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/setting');
    await waitForShellReady(page);
    await switchThemeOnAccount(page, 'light');
    const accountLight = await readThemeState(page);
    await switchThemeOnAccount(page, 'dark');
    const accountDark = await readThemeState(page);
    assertDistinctThemeLuminance(accountDark.bodyBg, accountLight.bodyBg, '/setting');

    await switchThemeOnAccount(page, 'system');
    await switchPresetOnAccount(page, 'stone');
    await switchPresetOnAccount(page, 'neutral');
    await switchPresetOnAccount(page, 'qsystem');
    await switchThemeOnAccount(page, 'light');

    // 3. Navigate to QHRM (/org) and create real staff member via POST /api/org/users
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/org');
    await waitForShellReady(page);
    await expect(page.getByRole('button', { name: 'Thêm nhân sự' })).toBeVisible();
    await assertCleanLayoutAndTokens(page, 'light');

    const newStaffEmail = `e2e-staff-${runSuffix}@qsystem.local`;
    const newStaffName = `Trần E2E ${runSuffix}`;
    await page.getByRole('button', { name: 'Thêm nhân sự' }).click();
    const userDialog = page.getByRole('dialog', { name: 'Thêm nhân sự mới' });
    await expect(userDialog).toBeVisible();
    await userDialog.getByLabel(/Họ và tên/).fill(newStaffName);
    await userDialog.getByLabel(/Email công việc/).fill(newStaffEmail);
    await userDialog.getByRole('group', { name: /Mật khẩu tạm/ }).locator('input').fill('StaffPass!2026');
    await userDialog.getByRole('button', { name: 'Tạo nhân sự' }).click();
    await expect(userDialog).toBeHidden();
    await expect(page.getByText(newStaffName).first()).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForShellReady(page);
    await expect(page.getByText(newStaffName).first()).toBeVisible();

    await assertResponsiveDarkAndLight(page, 'QHRM /org');

    // 4. Global Ctrl+K Command Palette
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole('button', { name: 'Tìm mọi thứ trong QSystem' })).toBeVisible();
    await page.keyboard.press('Control+k');
    const paletteDialog = page.getByRole('dialog', { name: 'Tìm nhanh' });
    await expect(paletteDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(paletteDialog).toBeHidden();

    // 5. Files page persists seeded file list after reload
    await page.goto('/files');
    await waitForShellReady(page);
    await expect(page.getByText('ke-hoach-nam.pdf').first()).toBeVisible();
    await setTheme(page, 'dark');
    await assertCleanLayoutAndTokens(page, 'dark');

    // 6. Notifications page persists readAt state on backend via header "Đánh dấu đã đọc"
    await page.goto('/notifications');
    await waitForShellReady(page);
    const notifList = page.getByRole('list', { name: 'Danh sách thông báo' });
    await expect(notifList.getByText('Yêu cầu duyệt ngân sách quý 4').first()).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Đánh dấu đã đọc' }).first().click();
    await expect(notifList.locator('li[data-unread="false"]').first()).toBeVisible();
    await expect(notifList.locator('li[data-unread="true"]')).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForShellReady(page);
    await expect(notifList.getByText('Yêu cầu duyệt ngân sách quý 4').first()).toBeVisible();
    await expect(notifList.locator('li[data-unread="false"]').first()).toBeVisible();
    await expect(notifList.locator('li[data-unread="true"]')).toHaveCount(0);

    // 7. QSocial internal network (/social): publish post, like, comment, reload persistence + Dark/Light viewports
    await page.setViewportSize({ width: 1440, height: 900 });
    await setTheme(page, 'dark');
    await page.goto('/social');
    await waitForShellReady(page);
    await expect(
      page.getByText('Thông báo triển khai kế hoạch vận hành quý 4 trên toàn hệ thống QSystem.').first(),
    ).toBeVisible();
    await assertCleanLayoutAndTokens(page, 'dark');

    const postText = `Cập nhật bảng tin nội bộ E2E ${runSuffix}`;
    const commentText = `Bình luận xác nhận E2E ${runSuffix}`;
    await page.getByRole('button', { name: 'Tạo bài viết' }).click();
    await page.getByLabel('Nội dung bài viết').fill(postText);
    await page.getByRole('button', { name: 'Đăng bài' }).click();

    const feed = page.getByRole('region', { name: 'Bảng tin' });
    const newPostArticle = feed.locator('article').filter({ hasText: postText }).first();
    await expect(newPostArticle).toBeVisible();
    const likeBtn = newPostArticle.getByRole('button', { name: /lượt thích$/ });
    await likeBtn.click();
    await expect(likeBtn).toHaveAttribute('aria-pressed', 'true');

    await newPostArticle.getByRole('button', { name: /bình luận$/ }).click();
    await newPostArticle.getByRole('textbox', { name: /^Bình luận bài viết của / }).fill(commentText);
    await newPostArticle.getByRole('button', { name: 'Gửi' }).click();
    await expect(newPostArticle.getByText(commentText)).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForShellReady(page);
    const reloadedPostArticle = feed.locator('article').filter({ hasText: postText }).first();
    await expect(reloadedPostArticle).toBeVisible();
    await expect(reloadedPostArticle.getByRole('button', { name: /lượt thích$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await reloadedPostArticle.getByRole('button', { name: /bình luận$/ }).click();
    await expect(reloadedPostArticle.getByText(commentText)).toBeVisible();

    await assertResponsiveDarkAndLight(page, 'QSocial /social');

    expect(pageErrors).toEqual([]);
  });
});
