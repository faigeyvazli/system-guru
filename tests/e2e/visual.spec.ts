import { expect, test } from '@playwright/test';
import { settle } from './helpers';
import { seedProgress } from './fixtures';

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
  { name: 'practice', path: '/practice/postgres/' },
  { name: 'situation', path: '/practice/postgres/alter-table-outage/' },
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
  { name: 'question-choose', step: 2, pick: false },
  { name: 'question-pick', step: 4, pick: true },
]) {
  test(`looks the same: ${q.name}`, async ({ page }) => {
    await page.goto(`/postgres/update-writes-new-row/#step-${q.step}`);
    await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
    const next = page.getByRole('button', { name: /Next step/ });
    // Open with the keyboard; on a mouse or keyboard device a pick question then focuses the stage, and Tab the first block.
    await next.focus();
    await next.press('Enter');
    await expect(page.locator('.question')).toBeVisible();
    const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    if (q.pick && !touch) {
      await page.keyboard.press('Tab');
      await expect(page.locator('svg[data-stage]').getByRole('button', { name: 'Block 100 on tile 1' })).toBeFocused();
    }
    await settle(page);
    // The pinned controls (mobile) sit wherever the page scrolled to.
    await expect(page.locator('.player')).toHaveScreenshot(`${q.name}.png`, {
      mask: [page.locator('.player .controls')],
    });
  });
}

test('looks the same: whatif', async ({ page }) => {
  await page.goto('/postgres/vacuum-cleans-up/#step-4');
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await page
    .getByRole('group', { name: 'What if: index on balance' })
    .getByRole('button', { name: 'yes', exact: true })
    .click();
  await expect(page.locator('[data-step-title]')).toHaveText('VACUUM frees every dead pointer');
  await page.mouse.move(0, 0);
  await settle(page);
  // Let the stage finish its morph before the picture.
  await page.waitForTimeout(1200);
  // The pinned controls (mobile) sit wherever the page scrolled to.
  await expect(page.locator('.player')).toHaveScreenshot('whatif.png', {
    mask: [page.locator('.player .controls')],
  });
});

test('looks the same: map', async ({ page }) => {
  await seedProgress(page, {
    'update-writes-new-row': { step: 7, total: 8, done: true },
    'table-pages': { step: 5, total: 6, done: true },
    'btree-levels': { step: 3, total: 8 },
    'messaging/consumer-groups': { step: 7, total: 8, done: true },
  });
  await page.goto('/courses/');
  await expect(page.locator('[data-map]')).toHaveClass(/\bis-ready\b/);
  await settle(page);
  await expect(page.locator('[data-map]')).toHaveScreenshot('map.png');
});
