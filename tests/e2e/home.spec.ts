import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

test('no continue card without saved progress', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Continue reading' })).toBeHidden();
});

test('the continue card resumes the lesson in progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true }, wal: { step: 3, total: 8 } });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Continue reading' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Write the diary first');
  await expect(card).toContainText('Step 4 of 8');
  await expect(card.getByRole('link', { name: /Resume/ })).toHaveAttribute('href', '/postgres/wal/');
});

test('the continue card offers to start the next lesson when everything before it is done', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Continue reading' });
  await expect(card).toContainText('Lesson 2:');
  await expect(card).toContainText('Not started yet');
  await expect(card.getByRole('link', { name: 'Start' })).toHaveAttribute('href', '/postgres/update-writes-new-row/');
  await expect(card.getByRole('link', { name: /Resume/ })).toHaveCount(0);
});

test('progress saved only for unknown lessons is ignored', async ({ page }) => {
  await seedProgress(page, { 'a-lesson-that-was-removed': { step: 2, total: 8 } });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Continue reading' })).toBeHidden();
  await expect(page.locator('[data-continue]').first()).toHaveText(/Start\s+PostgreSQL\s+Lesson 1/);
  await expect(page.locator('[data-continue]').first()).toHaveAttribute('href', '/postgres/table-pages/');
});

test('the courses page: one panel per course with title link, every module, facts and progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/courses/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pick a system to look inside');
  const panels = page.locator('.panel');
  await expect(panels).toHaveCount(5);
  const pg = panels.first();
  await expect(pg.getByRole('heading', { level: 2 }).getByRole('link')).toHaveAttribute('href', '/postgres/');
  await expect(pg.getByRole('list', { name: 'PostgreSQL modules' }).getByRole('link')).toHaveCount(9);
  await expect(pg.getByRole('link', { name: /How data sits on disk/ })).toHaveAttribute('href', '/postgres/#module-01');
  await expect(pg).toContainText('47 lessons · 9 modules');
  await expect(pg).toContainText('1 of 47 done');
  await expect(pg.locator('.panel__bar')).toHaveAttribute('data-pct', /^[1-9]/);
  const msg = panels.nth(1);
  await expect(msg.getByRole('heading', { level: 2 }).getByRole('link')).toHaveAttribute('href', '/messaging/');
  await expect(msg.getByRole('list', { name: 'Messaging modules' }).getByRole('link')).toHaveCount(8);
  await expect(msg).toContainText('32 lessons · 8 modules');
  await expect(msg).toContainText('Not started');
  const redis = panels.nth(2);
  await expect(redis.getByRole('heading', { level: 2 }).getByRole('link')).toHaveAttribute('href', '/redis/');
  await expect(redis).toContainText(/34 lessons · 8 modules · about \d+(\.5)? hours/);
  await expect(redis.getByRole('list', { name: 'Redis modules' }).getByRole('link')).toHaveCount(8);
  await expect(redis).toContainText('Not started');
  await expect(panels.nth(3)).toContainText(/32 lessons · 8 modules · about \d+(\.5)? hours/);
  await expect(panels.nth(3).getByRole('heading', { level: 2 }).getByRole('link')).toHaveAttribute(
    'href',
    '/kubernetes/',
  );
  await expect(panels.nth(4)).toContainText(/29 lessons · 8 modules · about \d+(\.5)? hours/);
  await expect(panels.nth(4)).toContainText('Checked against Prometheus and OpenTelemetry');
});

test('the home page lists every course briefly and links to all courses', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/');
  const strip = page.locator('#courses');
  await expect(strip.getByRole('heading', { level: 2 })).toHaveText('The courses');
  const cards = strip.getByRole('list', { name: 'Courses' }).getByRole('link');
  await expect(cards).toHaveCount(5);
  await expect(cards.first()).toHaveAttribute('href', '/postgres/');
  await expect(cards.first()).toContainText('47 lessons · 9 modules');
  await expect(cards.first()).toContainText('1 of 47 done');
  await expect(strip.getByRole('link', { name: 'All courses' })).toHaveAttribute('href', '/courses/');
  await expect(page.locator('.panel')).toHaveCount(0);
});

test('modules read down the first column, then the second', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/courses/');
  const links = page.getByRole('list', { name: 'PostgreSQL modules' }).getByRole('link');
  const box = async (i: number) => (await links.nth(i).boundingBox())!;
  // 9 modules: 01–05 in the left column, 06–09 in the right.
  expect((await box(1)).y).toBeGreaterThan((await box(0)).y);
  expect((await box(5)).x).toBeGreaterThan((await box(4)).x);
});

test('the lesson anatomy shows a real step with its four parts', async ({ page }) => {
  await page.goto('/');
  const how = page.locator('#how');
  await expect(how.getByRole('link', { name: 'Why UPDATE writes a new row' })).toHaveAttribute(
    'href',
    '/postgres/update-writes-new-row/',
  );
  await expect(how.locator('.anatomy__svg .iso-block').first()).toBeAttached();
  await expect(how.getByRole('table')).toBeVisible();
  await expect(how.getByRole('button', { name: 'Copy SQL' })).toBeVisible();
  await expect(how.locator('.anatomy__parts > li')).toHaveCount(4);
});

test('the continue card names the course', async ({ page }) => {
  await seedProgress(page, { wal: { step: 3, total: 8 } });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Continue reading' })).toContainText('PostgreSQL · Step 4 of 8');
});
