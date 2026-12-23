import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { settle } from './helpers';

const pages = [
  '/',
  '/courses/',
  '/postgres/',
  '/postgres/update-writes-new-row/',
  '/messaging/',
  '/redis/',
  '/kubernetes/',
  '/observability/',
  '/practice/',
  '/practice/postgres/',
  '/practice/postgres/bloated-table/',
  '/practice/messaging/',
  '/practice/messaging/one-slow-partition/',
  '/practice/redis/killed-at-two/',
  '/practice/kubernetes/no-new-pods/',
  '/practice/observability/pages-in-one-night/',
  '/no-such-page/',
];

for (const path of pages) {
  test(`no serious accessibility problems: ${path}`, async ({ page }) => {
    await page.goto(path);
    await settle(page);
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(serious).toEqual([]);
  });
}

test('an unknown address answers 404', async ({ page }) => {
  const response = await page.goto('/no-such-page/');
  expect(response?.status()).toBe(404);
});

test('arrow keys step through a lesson and update the address', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  // The player script adds is-ready once its key handler is attached.
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  const index = page.locator('[data-step-index]').first();
  await expect(index).toHaveText('Step 1 of 8');
  await page.keyboard.press('ArrowRight');
  await expect(index).toHaveText('Step 2 of 8');
  await expect(page).toHaveURL(/#step-2$/);
  await page.keyboard.press('ArrowLeft');
  await expect(index).toHaveText('Step 1 of 8');
});

test('the play control has a name and a pressed state', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  const play = page.locator('.player [data-play]');
  await expect(play).toHaveAttribute('aria-label', 'Play walkthrough');
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  // Under reduced motion the player may not advance; only the toggle's attributes matter here.
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(play).toHaveAttribute('aria-label', 'Pause walkthrough');
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(play).toHaveAttribute('aria-label', 'Play walkthrough');
});

test('no serious accessibility problems with search open', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', { name: 'Search lessons' }).click();
  await page.getByRole('combobox', { name: 'Search lessons' }).fill('wal');
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual(
    [],
  );
});

test('no serious accessibility problems with the course drawer open', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Course' })).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(
    result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});

// On phones a long statement scrolls sideways inside the code panel; keyboard users need to reach it to scroll it.
test('the code panel can be scrolled from the keyboard when the code is wider than it', async ({ page }) => {
  await page.goto('/postgres/vacuum-cleans-up/');
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  const pre = page.locator('.player [data-step-sql-pre]');
  const total = Number((await page.locator('[data-step-index]').first().textContent())?.match(/of (\d+)/)?.[1]);
  for (let step = 1; step <= total; step++) {
    // A #step-N address opens the step without asking its question.
    if (step > 1) await page.evaluate((n) => (location.hash = `#step-${n}`), step);
    await expect(page.locator('[data-step-index]').first()).toHaveText(`Step ${step} of ${total}`);
    const result = await new AxeBuilder({ page })
      .include('.player')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(result.violations.map((v) => v.id)).not.toContain('scrollable-region-focusable');
    const wide = await pre.evaluate((el) => el.scrollWidth > el.clientWidth);
    // A tab stop exactly when there is something to scroll.
    if (wide) await expect(pre).toHaveAttribute('tabindex', '0');
    else await expect(pre).not.toHaveAttribute('tabindex');
  }
  await expect(pre).toHaveAttribute('aria-label', 'psql code');

  // Step 1 is wider than the panel at 375px: focus it and scroll it with the arrow keys.
  if (test.info().project.name.startsWith('mobile')) {
    await page.evaluate(() => (location.hash = '#step-1'));
    await expect(page.locator('[data-step-index]').first()).toHaveText(`Step 1 of ${total}`);
    await expect(pre).toHaveAttribute('tabindex', '0');
    await pre.focus();
    await expect(pre).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => pre.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // The arrow scrolled the code; it did not step the lesson.
    await expect(page.locator('[data-step-index]').first()).toHaveText(`Step 1 of ${total}`);
  }
});
