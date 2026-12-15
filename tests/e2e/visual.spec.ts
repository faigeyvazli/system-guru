import { expect, test } from '@playwright/test';

/**
 * Screenshot baseline taken before the Phase 1 restructure. Phase 1 must not change these pages.
 * Phases 2 and 3 change the look on purpose and refresh the baseline with --update-snapshots.
 */
const pages = [
  { name: 'home', path: '/' },
  { name: 'lessons', path: '/lessons/' },
  { name: 'lesson', path: '/lessons/update-writes-new-row/' },
];

for (const p of pages) {
  test(`looks the same: ${p.name}`, async ({ page }) => {
    await page.goto(p.path);
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`${p.name}.png`, {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.01,
    });
  });
}
