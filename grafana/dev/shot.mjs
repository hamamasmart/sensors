// Screenshot helper for the dev Grafana.
//   node grafana/dev/shot.mjs <path> <out.png> [--open] [--ask "question"] [--wait 60]
// --open opens the assistant sidebar; --ask also sends a question and waits for the reply.
import { createRequire } from 'node:module';
// Playwright comes from the plugin's dev dependencies.
const require = createRequire(new URL('../plugins/grafana-assistant-app/package.json', import.meta.url));
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const [path, out] = args;
const flag = (n) => args.includes(n);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const base = process.env.GRAFANA_URL ?? 'http://127.0.0.1:3000';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(opt('--width', 1500)), height: Number(opt('--height', 950)) } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}/login`);
await page.fill('input[name="user"]', process.env.GRAFANA_USER ?? 'admin');
await page.fill('input[name="password"]', process.env.GRAFANA_PASSWORD ?? 'admin-dev');
await page.click('button[type="submit"]');
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
await page.goto(`${base}${path}`);
await page.waitForTimeout(3000);
if (flag('--open') || flag('--ask')) {
  await page.getByRole('button', { name: /Grafana Assistant/ }).first().click();
  await page.waitForTimeout(2500);
}
const ask = opt('--ask');
if (ask) {
  const input = page.locator('[data-extension-sidebar] textarea').first();
  await input.fill(ask);
  await input.press('Enter');
  await page.locator('[data-extension-sidebar] button[aria-label="Stop"]').waitFor({ timeout: 20000 }).catch(() => {});
  await page.locator('[data-extension-sidebar] button[aria-label="Stop"]').waitFor({ state: 'detached', timeout: Number(opt('--wait', 120)) * 1000 }).catch(() => {});
  await page.waitForTimeout(1000);
}
await page.screenshot({ path: out });
console.log(`url ${new URL(page.url()).pathname}`);
console.log(`saved ${out}${errors.length ? `; page errors: ${errors.join(' | ')}` : ''}`);
await browser.close();
