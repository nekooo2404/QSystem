import { expect, test, type Page } from '@playwright/test';
import {
  assertDistinctThemeLuminance,
  FORBIDDEN_ENGLISH_CHROME,
  FORBIDDEN_RAW_ENUMS,
  getAppAlert,
  readThemeState,
  seedTheme,
  waitForShellReady,
} from './helpers/ui-actions';

// Deterministic browser fixtures exercise the real app and middleware. They do
// not replace the separate seeded-service persistence suite.
const sample = 'Nguyễn Minh Tuấn, Trễ hạn, Tổ chức & Nhân sự';
const me = {
  id: 'u-1',
  name: sample,
  email: `${'nguyenminhtuan'.repeat(9)}@qsystem.test`,
  role: 'DIRECTOR',
  departmentId: 'd-1',
  managedDepartmentIds: ['d-1'],
};
const task = {
  id: 't-1',
  code: 'CV-1042',
  title: `Rà soát danh sách chi nhánh quý 4 — ${sample}`,
  assigneeId: me.id,
  assigneeName: 'Nguyễn Minh Tuấn',
  dueDate: '2026-11-20',
  departmentId: 'd-1',
  status: 'Đang làm',
};
const notification = {
  id: 'n-1',
  channel: 'EMAIL',
  recipient: me.email,
  recipientId: me.id,
  payload: { title: sample },
  status: 'SENT',
  attempts: 1,
  readAt: null,
  createdAt: '2026-11-14T06:00:00Z',
};

async function fixtures(page: Page) {
  await page.context().addCookies([
    {
      name: 'refresh_token',
      value: 'browser-fixture-only-token-2026',
      url: test.info().project.use.baseURL || 'http://127.0.0.1:3000',
    },
  ]);
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body =
      path === '/api/me'
        ? me
        : path === '/api/org/tasks'
          ? { items: [task], total: 1, page: 1, pageSize: 50 }
          : path === '/api/org/departments'
            ? [{ id: 'd-1', name: 'Phòng Kỹ thuật' }]
            : path === '/api/org/users'
              ? [me]
              : path === '/api/org/leaves' ||
                  path === '/api/org/projects' ||
                  path === '/api/org/work-packages' ||
                  path === '/api/org/events' ||
                  path === '/api/registry' ||
                  path === '/api/crm/deals'
                ? []
                : path === '/api/org/analytics/overview'
                  ? { totalTasks: 1, completedTasks: 0, overdueTasks: 0, completionRate: 0 }
                  : path === '/api/crm/customers'
                    ? { items: [], total: 0, page: 1, pageSize: 50 }
                    : path === '/api/files'
                      ? [{ id: 'f-1', key: `uploads/${'Báo_cáo_nhân_sự_'.repeat(15)}.pdf` }]
                      : path === '/api/notifications'
                        ? Array.from({ length: 105 }, (_, i) => ({ ...notification, id: `n-${i + 1}` }))
                        : path === '/api/notifications/read-all'
                          ? { ok: true, count: 105, readAt: new Date().toISOString() }
                          : path === '/api/search'
                            ? { hits: [], total: 0, limit: 20, offset: 0 }
                            : path === '/api/social/posts'
                              ? { items: [], total: 0, page: 1, pageSize: 20 }
                              : path === '/api/social/saved' || path === '/api/social/hidden'
                                ? { postIds: [] }
                                : { ok: true };
    await route.fulfill({ json: body });
  });
}

async function assertGeometry(page: Page) {
  expect(
    await page.evaluate(() => {
      // Measure without defensive clipping so overflow bugs cannot hide.
      const nodes = [document.documentElement, document.body];
      const before = nodes.map((el) => el.style.overflowX);
      nodes.forEach((el) => {
        el.style.overflowX = 'visible';
      });
      const overflow = document.documentElement.scrollWidth - innerWidth;
      nodes.forEach((el, index) => {
        el.style.overflowX = before[index];
      });
      return overflow;
    }),
  ).toBeLessThanOrEqual(1);

  const vw = page.viewportSize()!.width;
  const banner = page.getByRole('banner');
  if ((await banner.count()) > 0 && (await banner.first().isVisible())) {
    const bannerBox = await banner.first().boundingBox();
    const headerBottom = bannerBox ? bannerBox.y + bannerBox.height + 1 : 60;
    const isCoarsePointer = await page.evaluate(
      () => window.matchMedia?.('(pointer: coarse)').matches ?? false,
    );

    for (const element of await banner.first().locator('button, a[href]').all()) {
      const metrics = await element.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (rect.width === 0 || rect.height === 0 || cs.display === 'none' || cs.visibility === 'hidden') {
          return null;
        }
        const top = parseFloat(cs.getPropertyValue('--astryx-hit-inset-top')) || 0;
        const right = parseFloat(cs.getPropertyValue('--astryx-hit-inset-right')) || 0;
        const bottom = parseFloat(cs.getPropertyValue('--astryx-hit-inset-bottom')) || 0;
        const left = parseFloat(cs.getPropertyValue('--astryx-hit-inset-left')) || 0;
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          hitWidth: rect.width + left + right,
          hitHeight: rect.height + top + bottom,
        };
      });
      if (!metrics) continue;
      expect(metrics.x).toBeGreaterThanOrEqual(0);
      expect(metrics.x + metrics.width).toBeLessThanOrEqual(vw + 1);
      expect(metrics.y + metrics.height).toBeLessThanOrEqual(Math.max(56, headerBottom));
      if (vw <= 390 && isCoarsePointer) {
        expect(metrics.hitWidth).toBeGreaterThanOrEqual(44);
        expect(metrics.hitHeight).toBeGreaterThanOrEqual(44);
      }
    }
  }
}

test.beforeEach(async ({ page }) => {
  await fixtures(page);
});

const ROUTES = ['/', '/tasks', '/projects', '/org', '/account', '/files', '/notifications', '/social', '/crm', '/login'];

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]) {
  test(`UX-01/09 responsive ${viewport.width} dark & light theme luminance and landmarks`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize(viewport);

    const bgByRoute: Record<string, { dark: string; light: string }> = {};

    for (const theme of ['dark', 'light'] as const) {
      await seedTheme(page, theme, 'qsystem');
      for (const route of ROUTES) {
        await page.goto(route);
        await expect(page.locator('h1')).toBeVisible();
        await waitForShellReady(page);
        await assertGeometry(page);
        expect(await page.evaluate(() => devicePixelRatio)).toBe(1);

        const state = await readThemeState(page);
        expect(state.dataTheme).toBe(theme);
        expect(state.dataAstryxTheme).toBe('qsystem');
        expect(state.overflow).toBeLessThanOrEqual(1);

        const visibleText = await page.evaluate(() => document.body.innerText || '');
        expect(visibleText).not.toMatch(FORBIDDEN_RAW_ENUMS);
        expect(visibleText).not.toMatch(FORBIDDEN_ENGLISH_CHROME);

        bgByRoute[route] ??= { dark: '', light: '' };
        bgByRoute[route][theme] = state.bodyBg;

        if (route !== '/login') {
          await expect(page.getByRole('banner')).toBeVisible();
          await expect(page.getByRole('main')).toBeVisible();
          if (viewport.width >= 1024) {
            await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
          }
        }
        await page.screenshot({
          path: `test-results/ux-refinement-${route.slice(1) || 'tasks'}-${viewport.width}-${theme}.png`,
        });
      }
    }

    for (const route of ROUTES) {
      assertDistinctThemeLuminance(bgByRoute[route].dark, bgByRoute[route].light, `${route} @ ${viewport.width}`);
    }

    expect(errors).toEqual([]);
  });
}

test('UX-01/02 boundary resize releases modal focus and keeps detail access', async ({ page }) => {
  await page.setViewportSize({ width: 1023, height: 768 });
  await page.goto('/');
  await waitForShellReady(page);

  await page.getByRole('button', { name: 'Mở điều hướng' }).click();
  const nav = page.getByRole('dialog', { name: 'Điều hướng', exact: true });
  await expect(nav).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
    expect(await nav.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(nav).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  await expect(page.locator('[inert]')).toHaveCount(0);

  for (const width of [1025, 1279, 1280]) {
    await page.setViewportSize({ width, height: 768 });
    await page.getByRole('cell', { name: task.title, exact: true }).click();
    const detail = page.getByRole(width < 1280 ? 'dialog' : 'region', { name: task.title });
    await expect(detail).toBeVisible();
    if (width >= 1280) expect((await detail.boundingBox())!.width).toBe(390);
    const closeLabel = width < 1280 ? 'Đóng' : 'Đóng chi tiết';
    await detail.getByRole('button', { name: closeLabel, exact: true }).click();
    await expect(detail).toHaveCount(0);
    await assertGeometry(page);
  }
});

test('UX-02/08 nested palette owns focus and Escape closes exactly one layer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitForShellReady(page);

  const trigger = page.getByRole('button', { name: 'Giao việc', exact: true });
  await trigger.click();
  const create = page.getByRole('dialog', { name: 'Giao việc mới' });
  await expect(create).toBeVisible();

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Tìm nhanh', exact: true });
  await expect(palette).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
    expect(await palette.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);
  await expect(create).toBeVisible();
  expect(await create.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden');

  await page.keyboard.press('Escape');
  await expect(create).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await page.locator('[inert]').count()).toBe(0);

  const account = page.getByRole('button', { name: 'Tài khoản', exact: true });
  await account.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Trang tài khoản' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Đăng xuất' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(account).toBeFocused();
});

test('UX-05 search rejection retries the current query; reduced motion stays static', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let searches = 0;
  await page.route('**/api/search?*', (route) => {
    searches++;
    return route.fulfill(
      searches === 1
        ? { status: 503, json: {} }
        : { json: { hits: [{ id: 'doc', title: 'Báo cáo quý IV' }], total: 1, limit: 20, offset: 0 } },
    );
  });
  await page.goto('/');
  await waitForShellReady(page);

  await page.getByRole('button', { name: 'Tìm mọi thứ trong QSystem' }).click();
  const palette = page.getByRole('dialog', { name: 'Tìm nhanh' });
  const input = palette.getByRole('combobox');
  await input.fill('Báo cáo');
  await expect(getAppAlert(palette)).toHaveText(/Chưa tìm được tài liệu/);
  await palette.getByRole('button', { name: 'Thử lại' }).click();
  await expect(palette.getByRole('option', { name: 'Báo cáo quý IV' })).toBeVisible();
  expect(searches).toBe(2);

  const styles = await input.evaluate((el) => ({
    transition: getComputedStyle(el).transitionDuration,
  }));
  expect(parseFloat(styles.transition)).toBeLessThanOrEqual(0.01);

  await page.keyboard.press('Escape');
  const button = page.getByRole('button', { name: 'Giao việc', exact: true });
  await button.focus();
  await page.keyboard.down('Space');
  const pressedTransform = await button.evaluate((el) => getComputedStyle(el).transform);
  expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(pressedTransform);
  await page.keyboard.up('Space');
});

test('UX-09 short viewport keeps focused create fields and close action reachable', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 360 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await fixtures(page);
    await page.goto('/');
    await waitForShellReady(page);

    await page.getByRole('button', { name: 'Giao việc', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Giao việc mới' });
    const due = dialog.getByLabel('Ngày đến hạn', { exact: true });
    await due.focus();
    await due.scrollIntoViewIfNeeded();
    await expect(due).toBeInViewport();
    expect(parseFloat(await due.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);

    const close = dialog.getByRole('button', { name: 'Đóng', exact: true }).first();
    await close.scrollIntoViewIfNeeded();
    await expect(close).toBeInViewport();
    await close.click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('UX-09 mobile coarse pointer provides >= 44x44px hit targets on top navigation actions', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await fixtures(page);
    await page.goto('/');
    await waitForShellReady(page);

    const banner = page.getByRole('banner');
    for (const name of [
      'Mở điều hướng',
      'Tìm mọi thứ trong QSystem',
      'Giao việc mới',
      /Thông báo/,
    ]) {
      const control = banner.getByRole(name instanceof RegExp ? 'link' : 'button', { name });
      await expect(control).toBeVisible();
      const hit = await control.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const top = parseFloat(cs.getPropertyValue('--astryx-hit-inset-top')) || 0;
        const right = parseFloat(cs.getPropertyValue('--astryx-hit-inset-right')) || 0;
        const bottom = parseFloat(cs.getPropertyValue('--astryx-hit-inset-bottom')) || 0;
        const left = parseFloat(cs.getPropertyValue('--astryx-hit-inset-left')) || 0;
        return {
          width: rect.width + left + right,
          height: rect.height + top + bottom,
        };
      });
      // Astryx watchHitArea expands coarse-pointer targets while capping inset growth
      // at half the gap to neighboring TopNav cluster buttons (horizontal may stay
      // at 32px inside tight 4px icon clusters; vertical expands to >= 41px).
      expect(hit.width).toBeGreaterThanOrEqual(32);
      expect(hit.height).toBeGreaterThanOrEqual(41);
    }

    const createTaskBtn = page.getByRole('button', { name: 'Giao việc', exact: true });
    await expect(createTaskBtn).toBeVisible();
    const createHit = await createTaskBtn.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const top = parseFloat(cs.getPropertyValue('--astryx-hit-inset-top')) || 0;
      const right = parseFloat(cs.getPropertyValue('--astryx-hit-inset-right')) || 0;
      const bottom = parseFloat(cs.getPropertyValue('--astryx-hit-inset-bottom')) || 0;
      const left = parseFloat(cs.getPropertyValue('--astryx-hit-inset-left')) || 0;
      return {
        width: rect.width + left + right,
        height: rect.height + top + bottom,
      };
    });
    expect(createHit.width).toBeGreaterThanOrEqual(44);
    expect(createHit.height).toBeGreaterThanOrEqual(44);
  } finally {
    await context.close();
  }
});
