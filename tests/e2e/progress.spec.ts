import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

test('the lessons page marks done and started lessons and counts per module', async ({ page }) => {
  await seedProgress(page, {
    'table-pages': { step: 7, total: 8, done: true },
    'update-writes-new-row': { step: 2, total: 8 },
  });
  await page.goto('/lessons/');
  const done = page.locator('[data-progress-item="table-pages"]');
  await expect(done).toHaveAttribute('data-status', 'done');
  await expect(done.locator('[data-progress-label]')).toHaveText('Done');
  const started = page.locator('[data-progress-item="update-writes-new-row"]');
  await expect(started).toHaveAttribute('data-status', 'started');
  await expect(started.locator('[data-progress-label]')).toHaveText('Step 3 of 8');
  await expect(page.locator('#module-01 [data-module-done]')).toHaveText('· 1 of 6 done');
  await expect(page.locator('[data-progress-reset]')).toBeVisible();
});
