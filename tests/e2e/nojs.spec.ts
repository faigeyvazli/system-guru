import { expect, test } from '@playwright/test';

/** Without JavaScript, controls that need it are hidden, and the lesson's step list still shows. */
test.use({ javaScriptEnabled: false });

const jsOnly = ['[data-search-open]', '[data-drawer-open]', '[data-sql-copy]', '[data-filter]', '[data-continue-card]'];
const pages = ['/', '/lessons/', '/lessons/update-writes-new-row/', '/no-such-page/'];

for (const path of pages) {
  test(`no JS-only controls show without JavaScript: ${path}`, async ({ page }) => {
    await page.goto(path);
    for (const selector of jsOnly) {
      const found = page.locator(selector);
      for (let i = 0; i < (await found.count()); i++) await expect(found.nth(i), selector).toBeHidden();
    }
    // The pages do have these controls; the test would pass vacuously otherwise.
    expect(await page.locator('[data-search-open]').count()).toBeGreaterThan(0);
  });
}

test('the step list shows without JavaScript', async ({ page }) => {
  await page.goto('/lessons/update-writes-new-row/');
  await expect(page.locator('.steps__btn')).toHaveCount(8);
  for (const button of await page.locator('.steps__btn').all()) await expect(button).toBeVisible();
});
