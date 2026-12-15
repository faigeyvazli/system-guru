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
