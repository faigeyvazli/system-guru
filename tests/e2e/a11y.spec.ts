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
