import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Lesson questions (Question in src/lib/iso/types.ts). update-writes-new-row asks a choose question before step 3
 * (answer B) and a pick question before step 5 (answer: the block labelled 100 on tile 1).
 */
const lesson = '/postgres/update-writes-new-row/';

const open = async (page: Page, step: number) => {
  await page.goto(`${lesson}#step-${step}`);
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
};
const index = (page: Page) => page.locator('[data-step-index]').first();
const next = (page: Page) => page.getByRole('button', { name: /Next step/ });
const panel = (page: Page) => page.locator('.question');
const feedback = (page: Page) => page.locator('.feedback');

test('Next asks before a step with a question, and a right answer plays the step', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText('Question · before step 3');
  await expect(panel(page).getByRole('heading')).toBeFocused();
  await expect(page.locator('[data-narrative]')).toBeHidden();
  await expect(index(page)).toHaveText('Step 2 of 8');

  await panel(page)
    .getByRole('button', { name: /xmax = 741/ })
    .click();
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(feedback(page)).toHaveAttribute('data-feedback', 'right');
  await expect(feedback(page)).toContainText(/^\s*Right\./);
  await expect(feedback(page)).toBeFocused();
});

test('a wrong answer names the right one', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page)
    .getByRole('button', { name: /overwrites 100/ })
    .click();
  await expect(feedback(page)).toHaveAttribute('data-feedback', 'wrong');
  await expect(feedback(page)).toContainText('Not quite: the answer is B: The old version gets xmax = 741');
});

test('the feedback goes when the reader leaves the step', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page)
    .getByRole('button', { name: /xmax = 741/ })
    .click();
  await next(page).click();
  await expect(index(page)).toHaveText('Step 4 of 8');
  await expect(feedback(page)).toHaveCount(0);
});

test('Show me plays the step without feedback, and so does Next while asking', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page).getByRole('button', { name: 'Show me' }).click();
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(feedback(page)).toHaveCount(0);

  await open(page, 2);
  await next(page).click();
  await next(page).click();
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(panel(page)).toHaveCount(0);
});

test('Prev, the step bar and Esc leave the question without answering', async ({ page }, info) => {
  await open(page, 2);
  await next(page).click();
  await page.getByRole('button', { name: 'Previous step' }).click();
  await expect(index(page)).toHaveText('Step 1 of 8');
  await expect(panel(page)).toHaveCount(0);

  await open(page, 2);
  await next(page).click();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 2 of 8');
  await expect(next(page)).toBeFocused();

  // The step bar is hidden below 640px.
  if (info.project.name.startsWith('mobile')) return;
  await next(page).click();
  await page
    .getByRole('navigation', { name: 'Steps' })
    .getByRole('link', { name: /^Step 5:/ })
    .click();
  await expect(index(page)).toHaveText('Step 5 of 8');
  await expect(panel(page)).toHaveCount(0);
});

test('a link to a step opens it without asking', async ({ page }) => {
  await open(page, 3);
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(panel(page)).toHaveCount(0);
});

test('a pick question turns the blocks into buttons, and Enter picks one', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  await expect(panel(page)).toContainText(/(Click|Tap) a block on the stage\./);
  const stage = page.locator('svg[data-stage]');
  await expect(stage).toHaveAttribute('role', 'group');
  const block = stage.getByRole('button', { name: 'Block 100 on tile 1' });
  await block.focus();
  await page.keyboard.press('Enter');
  await expect(index(page)).toHaveText('Step 5 of 8');
  await expect(feedback(page)).toHaveAttribute('data-feedback', 'right');
  await expect(stage).toHaveAttribute('role', 'img');
  await expect(stage.getByRole('button')).toHaveCount(0);
});

test('a wrong pick names the right block', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  await page.locator('svg[data-stage]').getByRole('button', { name: 'Block 180 on tile 4' }).click();
  await expect(feedback(page)).toContainText('Not quite: the answer is Block 100 on tile 1.');
});

test('playing stops at a question', async ({ page }) => {
  test.slow();
  await open(page, 2);
  const play = page.locator('.player [data-play]');
  await play.click();
  await expect(panel(page)).toBeVisible({ timeout: 10_000 });
  await expect(play).toHaveAttribute('aria-pressed', 'false');
});

test('no serious accessibility problems with a question open', async ({ page }) => {
  for (const step of [2, 4]) {
    await open(page, step);
    await next(page).click();
    await expect(panel(page)).toBeVisible();
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(serious, `step ${step}`).toEqual([]);
  }
});
