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
  await expect(card.getByRole('link', { name: /Resume/ })).toHaveAttribute('href', '/lessons/wal/');
});

test('the continue card offers to start the next lesson when everything before it is done', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Continue reading' });
  await expect(card).toContainText('Lesson 2:');
  await expect(card).toContainText('Not started yet');
  await expect(card.getByRole('link', { name: 'Start' })).toHaveAttribute('href', '/lessons/update-writes-new-row/');
  await expect(card.getByRole('link', { name: /Resume/ })).toHaveCount(0);
});

test('progress saved only for unknown lessons is ignored', async ({ page }) => {
  await seedProgress(page, { 'a-lesson-that-was-removed': { step: 2, total: 8 } });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Continue reading' })).toBeHidden();
  await expect(page.locator('[data-continue]').first()).toHaveText(/Start lesson 1/);
  await expect(page.locator('[data-continue]').first()).toHaveAttribute('href', '/lessons/table-pages/');
});

test('nine module cards link to their section, with progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/');
  const cards = page.getByRole('list', { name: 'Modules' }).getByRole('listitem');
  await expect(cards).toHaveCount(9);
  const first = cards.first();
  await expect(first.getByRole('link')).toHaveAttribute('href', '/lessons/#module-01');
  await expect(first).toContainText('1 of 6 done');
  await expect(first.locator('.mcard__bar')).toHaveAttribute('data-pct', /^[1-9]/);
  // The bar is decorative; the link's name carries the progress in words, with no stray number.
  await expect(first.getByRole('link')).toHaveAccessibleName(/1 of 6 done$/);
});
