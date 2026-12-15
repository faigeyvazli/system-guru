import { expect, test } from '@playwright/test';

const lesson = '/lessons/update-writes-new-row/';

test('the copy button copies the current step SQL', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Copy SQL' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe('SELECT ctid, xmin, xmax, * FROM accounts;');
});

test('previous and next lessons are linked at the end', async ({ page }) => {
  await page.goto(lesson);
  const nav = page.getByRole('navigation', { name: 'More lessons' });
  await expect(nav.getByRole('link', { name: /Previous.*What a table really is/ })).toHaveAttribute(
    'href',
    '/lessons/table-pages/',
  );
  await expect(nav.getByRole('link', { name: /Next.*Who cleans up old rows/ })).toHaveAttribute(
    'href',
    '/lessons/vacuum-cleans-up/',
  );
});

test('desktop: the step list is open', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'));
  await page.goto(lesson);
  await expect(page.locator('details.steps-fold')).toHaveAttribute('open', '');
  await expect(page.getByRole('button', { name: /Writers get a transaction number/ })).toBeVisible();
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
