import { expect, test } from '@playwright/test';
import { seedLegacyProgress, seedProgress } from './fixtures';

test('the course page marks done and started lessons and counts per module', async ({ page }) => {
  await seedProgress(page, {
    'table-pages': { step: 7, total: 8, done: true },
    'update-writes-new-row': { step: 2, total: 8 },
  });
  await page.goto('/postgres/');
  const done = page.locator('[data-progress-item="postgres/table-pages"]');
  await expect(done).toHaveAttribute('data-status', 'done');
  await expect(done.locator('[data-progress-label]')).toHaveText('Done');
  const started = page.locator('[data-progress-item="postgres/update-writes-new-row"]');
  await expect(started).toHaveAttribute('data-status', 'started');
  await expect(started.locator('[data-progress-label]')).toHaveText('Step 3 of 8');
  await expect(page.locator('#module-01 [data-module-done]')).toHaveText('· 1 of 6 done');
  await expect(page.locator('[data-progress-reset]')).toBeVisible();
});

test('progress saved by Postgres Guru carries over to the PostgreSQL course', async ({ page }) => {
  await seedLegacyProgress(page, { 'table-pages': { step: 7, total: 8, done: true }, wal: { step: 3, total: 8 } });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Continue reading' })).toContainText('Write the diary first');
  await page.goto('/postgres/');
  await expect(page.locator('[data-progress-item="postgres/table-pages"]')).toHaveAttribute('data-status', 'done');
  expect(await page.evaluate(() => localStorage.getItem('postgres-guru:progress:v1'))).toBeNull();
});

test('reset on a course page clears only that course', async ({ page }) => {
  await seedProgress(page, { wal: { step: 3, total: 8 }, 'messaging/pub-sub': { step: 1, total: 8 } });
  await page.goto('/postgres/');
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-progress-reset]').click();
  await expect(page.locator('[data-progress-item="postgres/wal"]')).not.toHaveAttribute('data-status', /./);
  const kept = await page.evaluate(() =>
    Object.keys(JSON.parse(localStorage.getItem('system-guru:progress:v2') ?? '{}')),
  );
  expect(kept).toEqual(['messaging/pub-sub']);
});
