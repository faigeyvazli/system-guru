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
  await expect(page.locator('[data-continue]').first()).toHaveText(/Start lesson 1/);
  await expect(page.locator('[data-continue]').first()).toHaveAttribute('href', '/postgres/table-pages/');
});

test('one card per course links to its page, with progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/');
  const cards = page.getByRole('list', { name: 'Courses' }).getByRole('listitem');
  await expect(cards).toHaveCount(2);
  const first = cards.first();
  await expect(first.getByRole('link')).toHaveAttribute('href', '/postgres/');
  await expect(first).toContainText('1 of 47 done');
  await expect(first.locator('.mcard__bar')).toHaveAttribute('data-pct', /^[1-9]/);
  // The bar is decorative; the link's name carries the progress in words, with no stray number.
  await expect(first.getByRole('link')).toHaveAccessibleName(/1 of 47 done$/);
  const second = cards.nth(1);
  await expect(second.getByRole('link')).toHaveAttribute('href', '/messaging/');
  await expect(second).toContainText('In preparation');
  await expect(second).toContainText('32 lessons planned in 8 modules');
});

test('the continue card names the course', async ({ page }) => {
  await seedProgress(page, { wal: { step: 3, total: 8 } });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Continue reading' })).toContainText('PostgreSQL · Step 4 of 8');
});
