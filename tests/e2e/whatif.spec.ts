import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * What-if switches (WhatIf in src/lib/iso/types.ts). vacuum-cleans-up switches "index on balance" between no (its own
 * steps) and yes, which replaces steps 2, 4, 5 and 6. On its own value it asks before steps 3 and 4.
 */
const lesson = '/postgres/vacuum-cleans-up/';

const index = (page: Page) => page.locator('[data-step-index]').first();
const title = (page: Page) => page.locator('[data-step-title]');
const kicker = (page: Page) => page.locator('[data-whatif-kicker]');
const panel = (page: Page) => page.locator('.question');
const next = (page: Page) => page.getByRole('button', { name: /Next step/ });
const group = (page: Page) => page.getByRole('group', { name: 'What if: index on balance' });
const own = (page: Page) => group(page).getByRole('button', { name: 'no', exact: true });
const other = (page: Page) => group(page).getByRole('button', { name: 'yes', exact: true });
const block = (page: Page, id: string) => page.locator(`svg[data-stage] .iso-blocks [data-id="${id}"]`);

const open = async (page: Page, step: number) => {
  await page.goto(`${lesson}#step-${step}`);
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await expect(index(page)).toHaveText(`Step ${step} of 6`);
};

test("starts on the lesson's own value and names the steps it changes", async ({ page }) => {
  await open(page, 1);
  await expect(own(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(other(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.whatif__note')).toHaveText('Changes steps 2, 4, 5 and 6');
  await expect(kicker(page)).toBeHidden();
  const marked = await page
    .locator('.stepbar__seg--whatif')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-goto')) + 1));
  expect(marked).toEqual([2, 4, 5, 6]);
});

test('a flip keeps the step and swaps stage, text and code; flipping back restores them', async ({ page }) => {
  await open(page, 4);
  await expect(title(page)).toHaveText('VACUUM removes what no one can see');
  await expect(block(page, 't1')).toHaveCount(1);

  await other(page).click();
  await expect(index(page)).toHaveText('Step 4 of 6');
  await expect(title(page)).toHaveText('VACUUM frees every dead pointer');
  await expect(kicker(page)).toBeVisible();
  await expect(kicker(page)).toHaveText('What if index on balance = yes');
  await expect(block(page, 't1')).toHaveCount(0);
  await expect(page.locator('[data-step-sql]')).toContainText('heap_page_items');
  await expect(page.locator('.stepbar__seg[data-goto="3"]')).toHaveAttribute(
    'aria-label',
    'Step 4: VACUUM frees every dead pointer',
  );
  await expect(other(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(other(page)).toBeFocused();

  await own(page).click();
  await expect(title(page)).toHaveText('VACUUM removes what no one can see');
  await expect(block(page, 't1')).toHaveCount(1);
  await expect(kicker(page)).toBeHidden();
});

test('a shared step stays as it is, with the kicker on', async ({ page }) => {
  await open(page, 3);
  await other(page).click();
  await expect(title(page)).toHaveText('An open transaction blocks cleanup');
  await expect(kicker(page)).toBeVisible();
});

test('on the other value, Next plays a step with a question without asking', async ({ page }) => {
  await open(page, 2);
  await other(page).click();
  await next(page).click();
  await expect(index(page)).toHaveText('Step 3 of 6');
  await expect(panel(page)).toHaveCount(0);
});

test('a question open at the flip closes, and focus stays on the switch', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await expect(panel(page)).toBeVisible();
  await other(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 2 of 6');
  await expect(title(page)).toHaveText('An index on balance rules out HOT');
  await expect(other(page)).toBeFocused();
});

test("#step-N goes back to the lesson's own value, so the questions ask again", async ({ page }) => {
  await open(page, 4);
  await other(page).click();
  await expect(kicker(page)).toBeVisible();
  // "Try again" on the finish panel sets #step-1 and dispatches hashchange; a plain hash change does the same.
  await page.evaluate(() => {
    location.hash = '#step-1';
  });
  await expect(index(page)).toHaveText('Step 1 of 6');
  await expect(own(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(kicker(page)).toBeHidden();
  await next(page).click();
  await expect(index(page)).toHaveText('Step 2 of 6');
  await expect(title(page)).toHaveText('Updates stay on the page when they can');
  await next(page).click();
  await expect(panel(page)).toBeVisible();
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('a flip morphs the stage and flipping back restores it', async ({ page }) => {
    await open(page, 4);
    await expect(block(page, 't1')).toHaveCount(1);
    await other(page).click();
    await expect(block(page, 't1')).toHaveCount(0);
    await own(page).click();
    await expect(block(page, 't1')).toHaveCount(1);
  });
});

test('the keyboard reaches and presses both buttons', async ({ page }) => {
  await open(page, 1);
  await own(page).focus();
  await page.keyboard.press('Tab');
  await expect(other(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(other(page)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(own(page)).toHaveAttribute('aria-pressed', 'true');
});

test('no serious axe violations with the switch flipped', async ({ page }) => {
  await open(page, 4);
  await other(page).click();
  await expect(title(page)).toHaveText('VACUUM frees every dead pointer');
  // At 375px this lesson's SQL overflows the code panel on every step, flipped or not, and CodeBlock's <pre> is not
  // focusable: a code panel matter, not the switch's, so that one rule is left out here.
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .disableRules(['scrollable-region-focusable'])
    .analyze();
  const serious = result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious).toEqual([]);
});

test('a lesson without a switch has none', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await expect(page.locator('[data-whatif]')).toHaveCount(0);
  await expect(page.locator('[data-whatif-kicker]')).toHaveCount(0);
  await expect(page.locator('.stepbar__seg--whatif')).toHaveCount(0);
});
