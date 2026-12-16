import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

const seeded = {
  'table-pages': { step: 7, total: 8, done: true },
  'update-writes-new-row': { step: 2, total: 8 },
};

test('filter chips show counts and filter the list', async ({ page }) => {
  await seedProgress(page, seeded);
  await page.goto('/postgres/');
  const chips = page.getByRole('group', { name: 'Show lessons' });
  await expect(chips.getByRole('button', { name: /All 47/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.getByRole('button', { name: /In progress 1/ })).toBeVisible();
  await expect(chips.getByRole('button', { name: /Done 1/ })).toBeVisible();
  await expect(chips.getByRole('button', { name: /Not started 45/ })).toBeVisible();

  await chips.getByRole('button', { name: /Done/ }).click();
  await expect(page.locator('[data-progress-item]:visible')).toHaveCount(1);
  await expect(page.locator('#module-02')).toBeHidden();
  await expect(page.locator('#module-01')).toBeVisible();
});

test('a filter with no lessons says so and offers Show all', async ({ page }) => {
  await page.goto('/postgres/');
  await page
    .getByRole('group', { name: 'Show lessons' })
    .getByRole('button', { name: /Done 0/ })
    .click();
  await expect(page.getByText('No lessons here yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.locator('[data-progress-item]:visible')).toHaveCount(47);
  // The button disappears, so focus goes back to the chips instead of the page start.
  await expect(page.getByRole('button', { name: /All 47/ })).toBeFocused();
  await expect(page.getByRole('button', { name: /All 47/ })).toHaveAttribute('aria-pressed', 'true');
});

test('the jump bar links every module and marks the one in view', async ({ page }) => {
  await page.goto('/postgres/');
  const bar = page.getByRole('navigation', { name: 'Modules' });
  await expect(bar.getByRole('link')).toHaveCount(9);
  await bar.getByRole('link', { name: '05' }).click();
  await expect(page).toHaveURL(/#module-05$/);
  await expect(bar.getByRole('link', { name: '05' })).toHaveAttribute('aria-current', 'location');
});

test('the current link stays in view inside the bar without moving the page', async ({ page }) => {
  await page.goto('/postgres/');
  const y = await page.evaluate(() => {
    const top = document.getElementById('module-08')!.getBoundingClientRect().top;
    window.scrollTo(0, Math.round(top + window.scrollY - 200));
    return window.scrollY;
  });
  const link = page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: '08' });
  await expect(link).toHaveAttribute('aria-current', 'location');
  const inBar = await link.evaluate((a) => {
    const list = a.closest('ol')!.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    return r.left >= list.left - 1 && r.right <= list.right + 1;
  });
  expect(inBar).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
});

test('the jump bar scrolls inside itself, never the page', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'all nine links fit at 1440');
  await page.goto('/postgres/');
  const list = page.getByRole('navigation', { name: 'Modules' }).getByRole('list');
  const { scrollWidth, clientWidth } = await list.evaluate((l) => ({
    scrollWidth: l.scrollWidth,
    clientWidth: l.clientWidth,
  }));
  expect(scrollWidth).toBeGreaterThan(clientWidth);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    await page.evaluate(() => window.innerWidth),
  );
});

test('jump links to modules the filter hid are aria-disabled', async ({ page }) => {
  await seedProgress(page, seeded);
  await page.goto('/postgres/');
  await page.getByRole('group', { name: 'Show lessons' }).getByRole('button', { name: /Done/ }).click();
  const bar = page.getByRole('navigation', { name: 'Modules' });
  await expect(bar.getByRole('link', { name: /^Module 01 / })).not.toHaveAttribute('aria-disabled', 'true');
  for (const n of ['02', '05', '09']) {
    await expect(bar.getByRole('link', { name: new RegExp(`^Module ${n} `) })).toHaveAttribute('aria-disabled', 'true');
  }
});

test('the messaging course lists its 8 modules and 32 lessons, numbered within the course', async ({ page }) => {
  await page.goto('/messaging/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Messages and events');
  await expect(page.locator('.kicker').first()).toHaveText('Course 02');
  await expect(page.locator('[data-module]')).toHaveCount(8);
  const first = page.locator('[data-progress-item]').first();
  await expect(first).toHaveAttribute('href', '/messaging/call-or-message/');
  await expect(first).toContainText('01');
  await expect(page.locator('[data-progress-item]')).toHaveCount(32);
  await expect(page.locator('[data-filter]')).toBeVisible();
  await expect(page.getByRole('link', { name: /Apache Kafka docs/ })).toBeVisible();
});

test('a messaging lesson stays in its course: crumbs, pager and shell code', async ({ page }) => {
  await page.goto('/messaging/consumer-groups/');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Messaging');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link')).toHaveAttribute(
    'href',
    '/messaging/',
  );
  const pager = page.getByRole('navigation', { name: 'More lessons' }).getByRole('link');
  await expect(pager.first()).toHaveAttribute('href', '/messaging/partitions-offsets/');
  await expect(pager.last()).toHaveAttribute('href', '/messaging/keys-ordering/');
  await expect(page.locator('[data-step-sql-label]').first()).toHaveText('shell');
  await expect(page.getByRole('button', { name: 'Copy command' }).first()).toBeAttached();
});
