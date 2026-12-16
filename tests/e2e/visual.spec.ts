import { expect, test } from '@playwright/test';
import { settle } from './helpers';

/**
 * Screenshot baseline taken before the Phase 1 restructure. Phase 1 must not change these pages.
 * Phases 2 and 3 and content edits (lesson text, new lessons or modules) change them on purpose: see
 * "Visual regression tests" in CLAUDE.md for re-recording only the affected snapshots.
 */
const pages = [
  { name: 'home', path: '/' },
  { name: 'courses', path: '/courses/' },
  { name: 'course', path: '/postgres/' },
  { name: 'lesson', path: '/postgres/update-writes-new-row/' },
  { name: 'messaging', path: '/messaging/' },
  { name: 'redis', path: '/redis/' },
  { name: 'kubernetes', path: '/kubernetes/' },
  { name: 'observability', path: '/observability/' },
];

for (const p of pages) {
  test(`looks the same: ${p.name}`, async ({ page }) => {
    await page.goto(p.path);
    await settle(page);
    // Text anti-aliasing on these long pages differs between runs on the same machine (glyph shapes are
    // identical). Budget 15000 is about 1.5x the 9870 px maximum measured over 5 runs. Colours and boxes are
    // checked exactly by the style snapshots. If a run fails with only glyph-edge pixels between 10k and 15k,
    // raise the budget; never re-record.
    await expect(page).toHaveScreenshot(`${p.name}.png`, { fullPage: true, maxDiffPixels: 15000 });
  });
}

for (const q of [
  { name: 'question-choose', step: 2 },
  { name: 'question-pick', step: 4 },
]) {
  test(`looks the same: ${q.name}`, async ({ page }) => {
    await page.goto(`/postgres/update-writes-new-row/#step-${q.step}`);
    await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
    await page.getByRole('button', { name: /Next step/ }).click();
    await expect(page.locator('.question')).toBeVisible();
    if (q.step === 4)
      await page.locator('svg[data-stage]').getByRole('button', { name: 'Block 100 on tile 1' }).focus();
    await settle(page);
    await expect(page.locator('.player')).toHaveScreenshot(`${q.name}.png`);
  });
}
