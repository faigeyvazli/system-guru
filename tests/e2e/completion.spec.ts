import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

const lesson = '/postgres/update-writes-new-row/';

test('a lesson can be marked completed from its page, and the mark undone', async ({ page }) => {
  await page.goto(lesson);
  const toggle = page.locator('.lesson-head').getByRole('button', { name: 'Mark as completed' });
  await toggle.click();
  const done = page.locator('.lesson-head').getByRole('button', { name: 'Completed · undo' });
  await expect(done).toBeVisible();
  await expect(page.locator('#mark-status')).toHaveText('This lesson marked as completed.');
  // The finish panel's toggle agrees.
  await expect(page.locator('.finish').getByRole('button', { name: 'Completed · undo' })).toBeVisible();
  // The course page shows it done.
  await page.goto('/postgres/');
  await expect(page.locator('[data-progress-item="postgres/update-writes-new-row"]')).toHaveAttribute(
    'data-status',
    'done',
  );
  await expect(page.locator('[data-course-progress]')).toContainText('1 of 47 done');
  // Undo from the lesson page again: a lesson only marked, never opened past step 1, is forgotten.
  await page.goto(lesson);
  await page.locator('.lesson-head').getByRole('button', { name: 'Completed · undo' }).click();
  await expect(page.locator('.lesson-head').getByRole('button', { name: 'Mark as completed' })).toBeVisible();
});

test('a lesson row has its own check button', async ({ page }) => {
  await page.goto('/postgres/');
  const row = page.locator('[data-progress-item="postgres/table-pages"]');
  await page.getByRole('button', { name: 'Mark lesson 1 as completed' }).click();
  await expect(row).toHaveAttribute('data-status', 'done');
  await expect(row.locator('[data-progress-label]')).toHaveText('Done');
  await page.getByRole('button', { name: 'Mark lesson 1 as not completed' }).click();
  await expect(row).not.toHaveAttribute('data-status', /./);
  // 44px target.
  const box = (await page.getByRole('button', { name: 'Mark lesson 1 as completed' }).boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
});

test('a module can be marked completed in one click, and undone', async ({ page }) => {
  await seedProgress(page, { 'update-writes-new-row': { step: 3, total: 8 } });
  await page.goto('/postgres/');
  const mod = page.locator('#module-01');
  await mod.getByRole('button', { name: 'Mark module as completed' }).click();
  await expect(mod.locator('[data-progress-item][data-status="done"]')).toHaveCount(6);
  await expect(page.locator('[data-course-progress]')).toContainText('6 of 47 done');
  await expect(mod.getByRole('button', { name: 'Module completed · undo' })).toBeVisible();
  // Every lesson row's own button agrees.
  await expect(mod.getByRole('button', { name: /as not completed$/ })).toHaveCount(6);
  await mod.getByRole('button', { name: 'Module completed · undo' }).click();
  // The lesson you had opened keeps its place; the others are forgotten again.
  await expect(page.locator('[data-progress-item="postgres/update-writes-new-row"]')).toHaveAttribute(
    'data-status',
    'started',
  );
  await expect(mod.locator('[data-progress-item][data-status="done"]')).toHaveCount(0);
  await expect(page.locator('[data-course-progress]')).toContainText('0 of 47 done · 1 in progress');
});

test('the Courses menu lists every course with progress and closes with Esc', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'the menu is hidden at 640px and below');
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/postgres/');
  const button = page.getByRole('banner').getByRole('button', { name: 'Courses' });
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const panel = page.locator('#courses-menu');
  await expect(panel.getByRole('link', { name: /PostgreSQL internals/ })).toHaveAttribute('aria-current', 'true');
  await expect(panel).toContainText('1 of 47 done');
  await expect(panel.getByRole('link', { name: /Messages and events/ })).toHaveAttribute('href', '/messaging/');
  await expect(panel.getByRole('link', { name: /Redis inside/ })).toContainText('34 lessons');
  await expect(panel.getByRole('link', { name: /Containers and Kubernetes/ })).toContainText('32 lessons');
  await expect(panel.getByRole('link', { name: /Metrics, logs and traces/ })).toContainText('In preparation');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
  // A click elsewhere closes it too.
  await button.click();
  await page.locator('h1').click();
  await expect(panel).toBeHidden();
});

test('the footer maps the site: courses, ways in and sources', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('navigation', { name: 'Courses' }).getByRole('link')).toHaveCount(5);
  await expect(footer.getByRole('link', { name: 'How a lesson works' })).toHaveAttribute('href', '/#how');
  await expect(footer.getByRole('navigation', { name: 'Sources' }).getByRole('link')).toHaveCount(7);
  await footer.getByRole('button', { name: 'Search lessons' }).click();
  await expect(page.getByRole('dialog', { name: 'Search lessons' })).toBeVisible();
});
