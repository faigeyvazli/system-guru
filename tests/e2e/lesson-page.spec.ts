import { expect, test } from '@playwright/test';

const lesson = '/postgres/update-writes-new-row/';

test('the copy button copies the current step SQL', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Hold the 2 s reset back, so a slow run cannot clear "Copied" before the assertion reads it.
  await page.clock.install();
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Copy SQL' }).click();
  await expect(page.getByRole('button', { name: 'Copy SQL' })).toHaveText('Copied');
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toBeAttached();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe('SELECT ctid, xmin, xmax, * FROM accounts;');
});

test('a failed copy says so, then the label resets after 2 s', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    });
  });
  await page.goto(lesson);
  const button = page.getByRole('button', { name: 'Copy SQL' });
  await button.click();
  await expect(button).toHaveText('Copy failed');
  await expect(page.getByRole('status').filter({ hasText: 'Copy failed' })).toBeAttached();
  // A second click restarts the 2 s: 1.5 s after it, the label still shows the result.
  await page.clock.runFor(1500);
  await button.click();
  await page.clock.runFor(1500);
  await expect(button).toHaveText('Copy failed');
  await page.clock.runFor(600);
  await expect(button).toHaveText('Copy');
});

test('previous and next lessons are linked at the end', async ({ page }) => {
  await page.goto(lesson);
  const nav = page.getByRole('navigation', { name: 'More lessons' });
  await expect(nav.getByRole('link', { name: /Previous.*What a table really is/ })).toHaveAttribute(
    'href',
    '/postgres/table-pages/',
  );
  await expect(nav.getByRole('link', { name: /Next.*Who cleans up old rows/ })).toHaveAttribute(
    'href',
    '/postgres/vacuum-cleans-up/',
  );
});

test('the first lesson links only forward, the last only back', async ({ page }) => {
  await page.goto('/postgres/table-pages/');
  let nav = page.getByRole('navigation', { name: 'More lessons' });
  await expect(nav.getByRole('link', { name: /Next/ })).toHaveCount(1);
  await expect(nav.getByRole('link', { name: /Previous/ })).toHaveCount(0);
  await page.goto('/postgres/monitoring/');
  nav = page.getByRole('navigation', { name: 'More lessons' });
  await expect(nav.getByRole('link', { name: /Previous/ })).toHaveCount(1);
  await expect(nav.getByRole('link', { name: /Next/ })).toHaveCount(0);
});

test('the step list is folded at every width and opens on demand', async ({ page }) => {
  await page.goto(lesson);
  const fold = page.locator('details.steps-fold');
  await expect(fold).not.toHaveAttribute('open', '');
  await fold.locator('summary').click();
  await expect(fold).toHaveAttribute('open', '');
  await expect(page.getByRole('link', { name: /Writers get a transaction number/ }).last()).toBeVisible();
});

test('the step bar marks done, current and ahead, and jumps to a step', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'hidden below 640px');
  await page.goto(`${lesson}#step-3`);
  const bar = page.getByRole('navigation', { name: 'Steps' });
  const segs = bar.getByRole('link');
  await expect(segs).toHaveCount(8);
  await expect(segs.nth(2)).toHaveAttribute('aria-current', 'step');
  await expect(segs.nth(0)).toHaveClass(/is-done/);
  await expect(segs.nth(3)).not.toHaveClass(/is-done|is-current/);
  // Each segment is a 44px target, named by its step.
  expect((await segs.first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await bar.getByRole('link', { name: 'Step 6: DELETE only stamps xmax' }).click();
  await expect(page).toHaveURL(/#step-6$/);
  await expect(page.locator('[data-step-title]')).toHaveText('DELETE only stamps xmax');
  await expect(segs.nth(5)).toHaveAttribute('aria-current', 'step');
});

test('the step bar is hidden on phones', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'));
  await page.goto(lesson);
  await expect(page.getByRole('navigation', { name: 'Steps' })).toBeHidden();
});

test('the end of the last lesson leads back to the course', async ({ page }) => {
  await page.goto('/messaging/broker-monitoring/');
  const nav = page.getByRole('navigation', { name: 'More lessons' });
  await expect(nav.getByRole('link', { name: /End of the course/ })).toHaveAttribute('href', '/messaging/');
});

test('mobile: the step list is folded and the controls stay pinned while reading', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'));
  await page.goto(lesson);
  await expect(page.locator('details.steps-fold')).not.toHaveAttribute('open', '');
  // Scroll to the step text: the controls are still on screen, at the bottom.
  await page.locator('[data-step-title]').scrollIntoViewIfNeeded();
  const next = page.getByRole('button', { name: /Next step/ });
  await expect(next).toBeInViewport();
  const box = await next.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(812 - 90);
  // The stage comes before the step text.
  const stageTop = (await page.locator('.stage-card').boundingBox())?.y ?? 0;
  const textTop = (await page.locator('[data-step-title]').boundingBox())?.y ?? 0;
  expect(stageTop).toBeLessThan(textTop);
});

test('mobile: the step list is folded before the player script runs', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'));
  // Hold every bundled script, so the page is parsed and painted with no player.ts yet.
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/_astro/*.js', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(lesson, { waitUntil: 'commit' });
  await expect(page.locator('footer')).toBeAttached();
  await expect(page.locator('.player')).not.toHaveClass(/\bis-ready\b/);
  await expect(page.locator('details.steps-fold')).not.toHaveAttribute('open', '');
  await expect(page.locator('.steps__btn').first()).toBeHidden();
  release();
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await expect(page.locator('details.steps-fold')).not.toHaveAttribute('open', '');
});

test('a step link shows that step in place and updates the address', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  // On narrow screens the step list starts folded.
  const summary = page.locator('details.steps-fold > summary');
  if (await summary.isVisible()) await summary.click();
  await page
    .getByRole('list', { name: 'All steps' })
    .getByRole('link', { name: /UPDATE writes a whole new version/ })
    .click();
  await expect(page.locator('[data-step-index]').first()).toHaveText('Step 3 of 8');
  await expect(page).toHaveURL(/#step-3$/);
  // With JavaScript the static step sections are not in the page, so nothing scrolls away.
  await expect(page.locator('[data-static-steps]')).toHaveCount(0);
});

test('labels sit above blocks and arrows, so neither covers one', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/#step-4');
  const layers = await page.evaluate(() => {
    const svg = document.querySelector('[data-stage]')!;
    const kids = [...svg.children].map((c) => c.getAttribute('class') ?? c.tagName);
    const labels = [...svg.querySelectorAll('text.iso-label')];
    return {
      order: kids.filter((k) => /iso-(blocks|links|labels)/.test(k)),
      labels: labels.length,
      inLabelsLayer: labels.filter((l) => l.closest('.iso-labels')).length,
    };
  });
  expect(layers.order).toEqual(['iso-blocks', 'iso-links', 'iso-labels']);
  expect(layers.labels).toBeGreaterThan(0);
  expect(layers.inLabelsLayer).toBe(layers.labels);
});
