import { expect, test, type Page } from '@playwright/test';

/**
 * Screenshot baseline taken before the Phase 1 restructure. Phase 1 must not change these pages.
 * Phases 2 and 3 change the look on purpose and refresh the baseline with --update-snapshots.
 */

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  // Not document.fonts.check(): it is false when a weight the page never uses was never fetched.
  const loaded = await page.evaluate(() =>
    ['IBM Plex Sans', 'JetBrains Mono'].every((family) =>
      [...document.fonts].some((f) => f.family.replace(/"/g, '') === family && f.status === 'loaded'),
    ),
  );
  expect(loaded, 'fonts not loaded (network?)').toBe(true);
  // Let the swap from the fallback font finish painting before the shot.
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

const pages = [
  { name: 'home', path: '/' },
  { name: 'lessons', path: '/lessons/' },
  { name: 'lesson', path: '/lessons/update-writes-new-row/' },
];

for (const p of pages) {
  test(`looks the same: ${p.name}`, async ({ page }) => {
    await page.goto(p.path);
    await settle(page);
    // Text anti-aliasing on these long pages differs by a few thousand pixels between runs on the same
    // machine (glyph shapes are identical), so the pixel budget is wider than for the stage shots below.
    // The per-pixel colour threshold stays at 0.05 from the config; colour changes are guarded by the stage shots.
    await expect(page).toHaveScreenshot(`${p.name}.png`, { fullPage: true, maxDiffPixels: 15000 });
  });
}

/**
 * The stage SVG at chosen steps, so every block kind and link kind is drawn at least once.
 * Together these cover blocks: live, new, expiring, dead, frozen, redirect, pointer, header, chunk,
 * key, future, txn, snapshot, neutral; links: ctid, points, sees.
 */
const stages = [
  // live, new, expiring, txn, snapshot; links ctid, sees
  { slug: 'update-writes-new-row', step: 4 },
  // header, neutral, key, dead; links points, sees
  { slug: 'gist-exclusion', step: 5 },
  // future, chunk, frozen, header
  { slug: 'checkpoints', step: 5 },
  // header, pointer, live; link points
  { slug: 'table-pages', step: 1 },
  // redirect, live; link points
  { slug: 'vacuum-cleans-up', step: 4 },
];

for (const s of stages) {
  test(`stage looks the same: ${s.slug} step ${s.step}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'stage shots run on desktop only');
    await page.goto(`/lessons/${s.slug}/#step-${s.step}`);
    await settle(page);
    await expect(page.locator('[data-stage]').first()).toHaveScreenshot(`stage-${s.slug}-${s.step}.png`);
  });
}
