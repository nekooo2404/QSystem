import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const routes = ['login', '', 'tasks', 'projects', 'org', 'crm', 'social', 'files', 'notifications', 'account'];
const outputDir = path.resolve(process.cwd(), '..', '..', 'screenshots', 'dark');

await fs.mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
await context.addInitScript(() => localStorage.setItem('qsystem:theme', 'dark'));
const page = await context.newPage();
const report = [];

for (const route of routes) {
  const name = route || 'home';
  const response = await page.goto(`${baseURL}/${route}`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: `${outputDir}${name}.png`, fullPage: true });
  report.push({ route: `/${route}`, finalUrl: page.url(), status: response?.status() ?? null });
}

await fs.writeFile(`${outputDir}report.json`, `${JSON.stringify(report, null, 2)}\n`);
await browser.close();
console.log(JSON.stringify(report, null, 2));
