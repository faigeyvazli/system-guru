import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { seedProgress } from './fixtures';

const map = (page: Page) => page.locator('[data-map]');
const stage = (page: Page) => page.locator('[data-map-stage]');
const block = (page: Page, id: string) => stage(page).locator(`.iso-blocks [data-id="${id}"]`);
const open = async (page: Page) => {
  await page.goto('/courses/');
  await expect(map(page)).toHaveClass(/\bis-ready\b/);
};
const wide = (name: string) => !name.startsWith('mobile');
const KEY = 'system-guru:progress:v2';
type Data = { id: string; modules: { keys: string[] }[] }[];
const mapData = (page: Page) =>
  page.evaluate(() => JSON.parse(document.querySelector('[data-map-data]')!.textContent!)) as Promise<Data>;
const moduleCount = async (page: Page) => (await mapData(page)).reduce((n, c) => n + c.modules.length, 0);
const finish = (key: string) => JSON.stringify({ [key]: { step: 0, max: 0, total: 1, done: true, at: 1 } });

test('draws a flat grey block per module with nothing saved', async ({ page }) => {
  await open(page);
  const n = await moduleCount(page);
  await expect(stage(page).locator('.iso-blocks [data-id]')).toHaveCount(n);
  await expect(stage(page).locator('.iso-blocks [data-kind="neutral"]')).toHaveCount(n);
});

test('a finished lesson colours and raises its module', async ({ page }) => {
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  await expect(block(page, 'm-postgres-01')).toHaveAttribute('data-kind', 'course-postgres');
  const h = async (id: string) => (await block(page, id).boundingBox())!.height;
  expect(await h('m-postgres-01')).toBeGreaterThan(await h('m-postgres-02'));
});

test('from 640px every block is a link named for its module', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  await expect(stage(page)).toHaveAttribute('role', 'group');
  await expect(stage(page)).toHaveAttribute('aria-label', 'Progress map');
  await expect(stage(page).getByRole('link')).toHaveCount(await moduleCount(page));
  await expect(
    stage(page).getByRole('link', { name: /^PostgreSQL · Module 01 · How data sits on disk: 1 of \d+ done$/ }),
  ).toBeVisible();
  await expect(stage(page).getByRole('link', { name: /^Redis · Module 01 · .+: not started$/ })).toHaveCount(1);
});

test('Enter on a block opens its module, Space does not', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  const b = block(page, 'm-postgres-03');
  await b.focus();
  await page.keyboard.press(' ');
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/courses\/$/);
  await expect(b).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/postgres\/#module-03$/);
});

test('a click opens the module', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  await block(page, 'm-redis-02').click();
  await expect(page).toHaveURL(/\/redis\/#module-02$/);
});

test('below 640px the map is a picture with a summary', async ({ page }, info) => {
  test.skip(wide(info.project.name));
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  await expect(stage(page)).toHaveAttribute('role', 'img');
  await expect(stage(page)).toHaveAttribute(
    'aria-label',
    `Progress map: 1 of ${await moduleCount(page)} modules started`,
  );
  await expect(stage(page).getByRole('link')).toHaveCount(0);
});

test('a lesson finished in another tab raises its block', async ({ page, context }) => {
  await open(page);
  await expect(block(page, 'm-redis-01')).toHaveAttribute('data-kind', 'neutral');
  const key = (await mapData(page)).find((c) => c.id === 'redis')!.modules[0].keys[0];
  const other = await context.newPage();
  await other.goto('/courses/');
  await other.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, finish(key)]);
  await expect(block(page, 'm-redis-01')).toHaveAttribute('data-kind', 'course-redis');
  await other.close();
});

test('a progress change keeps focus on the focused block', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  const b = block(page, 'm-postgres-03');
  await b.focus();
  const key = (await mapData(page)).find((c) => c.id === 'redis')!.modules[0].keys[0];
  await page.evaluate(
    ([k, v]) => {
      localStorage.setItem(k, v);
      window.dispatchEvent(new CustomEvent('system-guru:progress'));
    },
    [KEY, finish(key)],
  );
  await expect(block(page, 'm-redis-01')).toHaveAttribute('data-kind', 'course-redis');
  await expect(b).toBeFocused();
});

test('an update with no change leaves the blocks and focus alone', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  const b = block(page, 'm-postgres-03');
  await b.focus();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('system-guru:progress')));
  await expect(b).toBeFocused();
  await expect(b).toHaveAttribute('data-kind', 'neutral');
  await expect(stage(page).getByRole('link')).toHaveCount(await moduleCount(page));
});

test('clicking empty map space does not draw a focus outline on the map', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  await expect(stage(page)).not.toHaveAttribute('tabindex', /.*/);
  const box = (await stage(page).boundingBox())!;
  await page.mouse.click(box.x + 4, box.y + 4);
  await expect(stage(page)).not.toBeFocused();
});

test('Tab from the heading reaches the first block', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  await page.locator('#map-title').evaluate((h) => {
    h.setAttribute('tabindex', '-1');
    (h as HTMLElement).focus();
  });
  const focused = stage(page).locator('[role=link]:focus');
  for (let i = 0; i < 6 && !(await focused.count()); i++) await page.keyboard.press('Tab');
  const first = await stage(page).locator('.iso-blocks [role=link]').first().getAttribute('data-id');
  await expect(focused).toHaveAttribute('data-id', first!);
});

test('Ctrl-click opens the module in a new tab and leaves the map', async ({ page, context }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  const popup = context.waitForEvent('page');
  await block(page, 'm-redis-02').click({ modifiers: ['ControlOrMeta'] });
  const tab = await popup;
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/\/redis\/#module-02$/);
  await expect(page).toHaveURL(/\/courses\/$/);
});

test('crossing 640px swaps links for a picture and back', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  const n = await moduleCount(page);
  const check = async (role: string, label: RegExp, links: number, tabindex: boolean) => {
    await expect(stage(page)).toHaveAttribute('role', role);
    await expect(stage(page)).toHaveAttribute('aria-label', label);
    await expect(stage(page).getByRole('link')).toHaveCount(links);
    if (tabindex) await expect(stage(page)).toHaveAttribute('tabindex', '-1');
    else await expect(stage(page)).not.toHaveAttribute('tabindex', /.*/);
  };
  await check('group', /^Progress map$/, n, false);
  await page.setViewportSize({ width: 375, height: 800 });
  await check('img', /^Progress map: 0 of \d+ modules started$/, 0, false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await check('group', /^Progress map$/, n, false);
});

test('no serious accessibility problems with the map', async ({ page }) => {
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious).toEqual([]);
});
