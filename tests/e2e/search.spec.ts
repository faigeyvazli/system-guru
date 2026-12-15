import { expect, test } from '@playwright/test';

const openButton = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Search lessons' });
const box = (page: import('@playwright/test').Page) => page.getByRole('combobox', { name: 'Search lessons' });

test('opens from the header, lists modules for an empty query, and closes with Esc back to the button', async ({
  page,
}) => {
  await page.goto('/');
  await openButton(page).click();
  await expect(page.getByRole('dialog', { name: 'Search lessons' })).toBeVisible();
  await expect(box(page)).toBeFocused();
  await expect(page.getByRole('option')).toHaveCount(9);
  await expect(page.getByRole('option').first()).toContainText('Module 01');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(openButton(page)).toBeFocused();
});

test('⌘K / Ctrl K opens it from anywhere', async ({ page }) => {
  await page.goto('/lessons/update-writes-new-row/');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(box(page)).toBeFocused();
});

test('typing filters, arrows move, Enter opens the lesson', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  // "cleans up" appears only in the title of "Who cleans up old rows" (checked when this plan was written).
  await box(page).fill('cleans up');
  const options = page.getByRole('option');
  await expect(options.first()).toContainText('Who cleans up old rows');
  await expect(box(page)).toHaveAttribute('aria-activedescendant', /.+/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/lessons\/vacuum-cleans-up\/$/);
});

test('a step-title match shows the step', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  // "unfrozen" appears only in a step title of xid-wraparound, not in any lesson title or summary.
  await box(page).fill('unfrozen');
  await expect(page.getByRole('option').first()).toContainText('Step: Each table tracks its oldest unfrozen row');
});

test('no match says so and links to the lessons page', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('zzzz-no-such-word');
  await expect(page.getByText('No lesson matches')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'All lessons' })).toHaveAttribute(
    'href',
    '/lessons/',
  );
});

test('the 404 page offers search', async ({ page }) => {
  await page.goto('/no-such-page/');
  await page.getByRole('main').getByRole('button', { name: 'Search lessons' }).click();
  await expect(box(page)).toBeFocused();
});

test('keys inside the open dialog do not step the lesson behind it', async ({ page }) => {
  await page.goto('/lessons/update-writes-new-row/');
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await openButton(page).click();
  await expect(box(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close search' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('[data-step-index]').first()).toHaveText('Step 1 of 8');
});
