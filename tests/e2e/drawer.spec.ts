import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

const lesson = '/postgres/update-writes-new-row/';

test('the Course button opens the outline with this lesson marked; Esc returns focus', async ({ page }) => {
  await page.goto(lesson);
  const button = page.getByRole('button', { name: 'Course', exact: true });
  await button.click();
  const drawer = page.getByRole('dialog', { name: 'Course' });
  await expect(drawer).toBeVisible();
  const current = drawer.locator('a[aria-current="page"]');
  await expect(current).toHaveAttribute('href', lesson);
  await expect(current).toBeInViewport();
  await expect(drawer.getByRole('link')).toHaveCount(47);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(button).toBeFocused();
});

test('the drawer is titled by an h2, so the outline h3s nest under it', async ({ page }) => {
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Course' });
  await expect(drawer.getByRole('heading', { level: 2, name: 'Course' })).toBeVisible();
  await expect(drawer.getByRole('heading', { level: 3 })).toHaveCount(9);
});

test('dialogs do not animate under reduced motion', async ({ page }) => {
  // The config runs every project with reducedMotion: 'reduce'. The dialog's own open animation is checked;
  // the input's focus ring still gets the global 0.01 ms transition.
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Course' });
  await expect(drawer).toBeVisible();
  expect(await drawer.evaluate((d) => d.getAnimations().length)).toBe(0);
  await page.keyboard.press('Escape');
  await page.getByRole('banner').getByRole('button', { name: 'Search lessons' }).click();
  const search = page.getByRole('dialog', { name: 'Search lessons' });
  await expect(search).toBeVisible();
  expect(await search.evaluate((d) => d.getAnimations().length)).toBe(0);
});

test('clicking the backdrop closes it', async ({ page }) => {
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  const box = await page.getByRole('dialog', { name: 'Course' }).boundingBox();
  await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) + 10, 300);
  await expect(page.getByRole('dialog', { name: 'Course' })).toBeHidden();
});

test('the outline shows saved progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  await expect(page.getByRole('dialog').locator('[data-progress-item="postgres/table-pages"]')).toHaveAttribute(
    'data-status',
    'done',
  );
});

test('arrow keys do not step the lesson while the drawer is open', async ({ page }) => {
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-step-index]').first()).toHaveText('Step 1 of 8');
});

test('prerequisites sit in a disclosure; ones that are lessons link to them', async ({ page }) => {
  await page.goto(lesson);
  const pre = page.locator('details.prereq');
  await expect(pre).not.toHaveAttribute('open', '');
  await pre.locator('summary').click();
  await expect(pre.getByRole('link', { name: 'What a table really is' })).toHaveAttribute(
    'href',
    '/postgres/table-pages/',
  );
  await expect(pre.getByText('BEGIN, COMMIT and ROLLBACK')).toBeVisible();
});

test('the meta line reads minutes and versions on one line', async ({ page }) => {
  await page.goto(lesson);
  await expect(page.locator('.meta-line')).toContainText('10 min');
  await expect(page.locator('.meta-line')).toContainText('PostgreSQL 13 to 18');
});

test('opening the drawer scrolls the outline to a later lesson, not the page behind', async ({ page }) => {
  await page.goto('/postgres/work-mem/');
  // Scroll the page, then press the button from script: a real click would first scroll it into view.
  await page.evaluate(() => window.scrollTo(0, 300));
  const before = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-drawer-open]')?.click());
  const drawer = page.getByRole('dialog', { name: 'Course' });
  await expect(drawer.locator('a[aria-current="page"]')).toBeInViewport();
  expect(await drawer.locator('[data-drawer-body]').evaluate((b) => b.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});
