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
  await expect(page.getByRole('main').getByRole('link', { name: /Apache Kafka docs/ })).toBeVisible();
});

test('a messaging lesson stays in its course: crumbs, pager and shell code', async ({ page }) => {
  await page.goto('/messaging/consumer-groups/');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Messaging');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link')).toHaveAttribute(
    'href',
    '/messaging/',
  );
  const pager = page.getByRole('navigation', { name: 'More lessons' });
  await expect(pager.getByRole('link', { name: /^Previous/ })).toHaveAttribute(
    'href',
    '/messaging/partitions-offsets/',
  );
  await expect(pager.getByRole('link', { name: /^Next/ })).toHaveAttribute('href', '/messaging/keys-ordering/');
  await expect(page.locator('[data-step-sql-label]').first()).toHaveText('shell');
  await expect(page.getByRole('button', { name: 'Copy command' }).first()).toBeAttached();
});

test('the progress card counts this course and continues where you left off', async ({ page }) => {
  await seedProgress(page, {
    'table-pages': { step: 7, total: 8, done: true },
    'vacuum-cleans-up': { step: 3, total: 8 },
    'messaging/pub-sub': { step: 1, total: 9 },
  });
  await page.goto('/postgres/');
  const card = page.locator('[data-course-progress]');
  await expect(card).toContainText('1 of 47 done · 1 in progress');
  await expect(card.getByRole('link', { name: /Continue lesson 3/ })).toHaveAttribute(
    'href',
    '/postgres/vacuum-cleans-up/',
  );
  await expect(card).toContainText('Who cleans up old rows');
});

test('the progress card starts at lesson 1 with nothing saved', async ({ page }) => {
  await page.goto('/messaging/');
  const card = page.locator('[data-course-progress]');
  await expect(card).toContainText('Not started');
  await expect(card.getByRole('link', { name: /Start lesson 1/ })).toHaveAttribute(
    'href',
    '/messaging/call-or-message/',
  );
});

test('a planned course lists its modules and planned lessons; Continue spans every course', async ({ page }) => {
  await seedProgress(page, { wal: { step: 3, total: 8 } });
  await page.goto('/observability/');
  await expect(page.locator('.kicker')).toHaveText('Course 05 · In preparation');
  await expect(page.getByText('29 lessons planned · 8 modules')).toBeVisible();
  await expect(page.locator('.planned__item')).toHaveCount(29);
  await expect(page.locator('#module-06')).toContainText('A pipeline between the app and storage');
  await expect(page.getByRole('group', { name: 'Show lessons' })).toHaveCount(0);
  // Nothing to start in Observability yet, so the header continues the lesson in progress elsewhere.
  await expect(page.getByRole('banner').locator('[data-continue]')).toHaveAttribute('href', '/postgres/wal/');
});

test('the Redis course lists its 8 modules and 34 lessons, with shell code', async ({ page }) => {
  await page.goto('/redis/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Redis inside');
  await expect(page.locator('.kicker').first()).toHaveText('Course 03');
  await expect(page.locator('[data-module]')).toHaveCount(8);
  const first = page.locator('[data-progress-item]').first();
  await expect(first).toHaveAttribute('href', '/redis/event-loop/');
  await expect(page.locator('[data-progress-item]')).toHaveCount(34);
  await page.goto('/redis/event-loop/');
  await expect(page.getByRole('button', { name: 'Copy command' })).toBeVisible();
});

test('the Kubernetes course lists its 8 modules and 32 lessons', async ({ page }) => {
  await page.goto('/kubernetes/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Containers and Kubernetes');
  await expect(page.locator('.kicker').first()).toHaveText('Course 04');
  await expect(page.locator('[data-module]')).toHaveCount(8);
  await expect(page.locator('[data-progress-item]').first()).toHaveAttribute('href', '/kubernetes/namespaces/');
  await expect(page.locator('[data-progress-item]')).toHaveCount(32);
});

test('desktop: the module outline shows titles and per-module progress beside the lessons', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'the outline is the desktop layout');
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/postgres/');
  const outline = page.getByRole('navigation', { name: 'Modules' });
  const first = outline.getByRole('link', { name: 'Module 01 How data sits on disk' });
  await expect(first).toBeVisible();
  await expect(first.locator('.jump__count')).toHaveAttribute('data-n', '1/6');
  // Beside the lessons, not above them.
  const nav = (await outline.boundingBox())!;
  const list = (await page.locator('#module-01').boundingBox())!;
  expect(nav.x + nav.width).toBeLessThanOrEqual(list.x);
});
