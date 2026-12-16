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

test('draws 41 flat grey blocks with nothing saved', async ({ page }) => {
  await open(page);
  await expect(stage(page).locator('.iso-blocks [data-id]')).toHaveCount(41);
  await expect(stage(page).locator('.iso-blocks [data-kind="neutral"]')).toHaveCount(41);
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
  await expect(stage(page).getByRole('link')).toHaveCount(41);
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
  await expect(page).toHaveURL(/\/courses\/$/);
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
  await expect(stage(page)).toHaveAttribute('aria-label', 'Progress map: 1 of 41 modules started');
  await expect(stage(page).getByRole('link')).toHaveCount(0);
});

test('a lesson finished in another tab raises its block', async ({ page }) => {
  await open(page);
  await expect(block(page, 'm-redis-01')).toHaveAttribute('data-kind', 'neutral');
  await page.evaluate(() => {
    const data = JSON.parse(document.querySelector('[data-map-data]')!.textContent!);
    const key = data[2].modules[0].keys[0];
    localStorage.setItem(
      'system-guru:progress:v2',
      JSON.stringify({ [key]: { step: 0, max: 0, total: 1, done: true, at: 1 } }),
    );
    window.dispatchEvent(new CustomEvent('system-guru:progress'));
  });
  await expect(block(page, 'm-redis-01')).toHaveAttribute('data-kind', 'course-redis');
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
