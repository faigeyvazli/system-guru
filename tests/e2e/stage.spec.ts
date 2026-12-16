import { expect, test } from '@playwright/test';
import { collectStyles, settle, stages } from './helpers';

/**
 * The stage SVG at chosen steps (see `stages` in helpers.ts), so every block kind and link kind is
 * drawn at least once. Each state gets a screenshot and an exact computed-style snapshot, which
 * catches a changed stage hex that a pixel threshold could miss. Desktop only (see playwright.config.ts).
 */
for (const s of stages) {
  test(`stage looks the same: ${s.slug} step ${s.step}`, async ({ page }) => {
    await page.goto(`/postgres/${s.slug}/#step-${s.step}`);
    await settle(page);
    await expect(page.locator('[data-stage]').first()).toHaveScreenshot(`stage-${s.slug}-${s.step}.png`);
    const data = await collectStyles(page, '[data-stage]');
    expect(JSON.stringify(data, null, 1)).toMatchSnapshot(`stage-${s.slug}-${s.step}-styles.json`);
  });
}
