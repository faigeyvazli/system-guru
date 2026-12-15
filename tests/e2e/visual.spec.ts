import { expect, test } from '@playwright/test';
import { settle } from './helpers';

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
    await settle(page);
    // Text anti-aliasing on these long pages differs between runs on the same machine (glyph shapes are
    // identical). Measured with a budget of 0 over 5 runs: up to 9870 pixels (mobile lessons page). Twice
    // that is above 15000, so the budget is capped at 15000, wider than for the stage shots.
    // The per-pixel colour threshold stays at 0.05 from the config; colours are guarded exactly by the style snapshots.
    await expect(page).toHaveScreenshot(`${p.name}.png`, { fullPage: true, maxDiffPixels: 15000 });
  });
}
