import { expect, type Page } from '@playwright/test';

/**
 * Wait until web fonts have loaded and the layout has settled, and fail loudly when they did not load.
 * `document.fonts.ready` can resolve before the browser has even requested a face, so wait for the
 * network to go idle first, then for the fonts, then for two frames.
 */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  // Not document.fonts.check(): it is false when a weight the page never uses was never fetched.
  const loaded = await page.evaluate(() =>
    ['IBM Plex Sans', 'JetBrains Mono'].every((family) =>
      [...document.fonts].some((f) => f.family.replace(/"/g, '') === family && f.status === 'loaded'),
    ),
  );
  expect(loaded, 'fonts not loaded (network?)').toBe(true);
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}
