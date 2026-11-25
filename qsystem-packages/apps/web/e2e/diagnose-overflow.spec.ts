import { expect, test } from '@playwright/test';
import { installApiMocks } from './fixtures/mock-api';
import { attachErrorCollectors, waitForShellReady } from './helpers/ui-actions';

test('diagnose horizontal overflow across responsive viewports', async ({ page }) => {
  const errors = attachErrorCollectors(page);
  await installApiMocks(page, { role: 'DIRECTOR' });

  for (const vp of [
    { width: 375, height: 812 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto('/projects', { waitUntil: 'load' });
    await waitForShellReady(page);

    const overflowElements = await page.evaluate(() => {
      const html = document.documentElement;
      const body = document.body;
      const prevHtml = html.style.overflowX;
      const prevBody = body.style.overflowX;
      html.style.overflowX = 'visible';
      body.style.overflowX = 'visible';

      const vw = window.innerWidth;
      const elements: Array<{
        tag: string;
        role: string | null;
        ariaLabel: string | null;
        rect: { left: number; right: number; width: number };
        overflowX: string;
        text: string;
      }> = [];

      const hasScrollAncestorFittingViewport = (el: HTMLElement): boolean => {
        let cur = el.parentElement;
        while (cur && cur !== body && cur !== html) {
          const curStyle = window.getComputedStyle(cur);
          if (
            (curStyle.overflowX === 'auto' || curStyle.overflowX === 'scroll') &&
            cur.scrollWidth > cur.clientWidth + 1
          ) {
            const curRect = cur.getBoundingClientRect();
            if (curRect.left >= -1 && curRect.right <= vw + 1) {
              return true;
            }
          }
          cur = cur.parentElement;
        }
        return false;
      };

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      let node: Node | null = null;
      while ((node = walker.nextNode()) !== null) {
        if (!(node instanceof HTMLElement)) continue;
        if (node === html || node === body) continue;
        if (node.closest('[aria-hidden="true"], [hidden], [inert]')) continue;
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = node.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.width > vw + 1 || rect.left < -1 || rect.right > vw + 1) {
          if (hasScrollAncestorFittingViewport(node)) continue;
          elements.push({
            tag: node.tagName,
            role: node.getAttribute('role'),
            ariaLabel: node.getAttribute('aria-label'),
            rect: { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) },
            overflowX: style.overflowX,
            text: (node.textContent || '').trim().slice(0, 60),
          });
        }
      }

      html.style.overflowX = prevHtml;
      body.style.overflowX = prevBody;
      return elements.sort((a, b) => b.rect.width - a.rect.width);
    });

    expect(
      overflowElements,
      `Overflow elements at ${vp.width}x${vp.height}: ${JSON.stringify(overflowElements.slice(0, 10))}`,
    ).toEqual([]);
  }

  errors.assertNoRuntimeErrors();
});
