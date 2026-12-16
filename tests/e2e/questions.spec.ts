import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { seedAnswers, seedProgress } from './fixtures';

/**
 * Lesson questions (Question in src/lib/iso/types.ts). update-writes-new-row asks a choose question before step 3
 * (answer B) and a pick question before step 5 (answer: the block labelled 100 on tile 1).
 */
const lesson = '/postgres/update-writes-new-row/';

const open = async (page: Page, step: number) => {
  await page.goto(`${lesson}#step-${step}`);
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  // A same-page hash change re-renders through hashchange: wait for it to land.
  await expect(index(page)).toHaveText(`Step ${step} of 8`);
};
const index = (page: Page) => page.locator('[data-step-index]').first();
const next = (page: Page) => page.getByRole('button', { name: /Next step/ });
const panel = (page: Page) => page.locator('.question');
const feedback = (page: Page) => page.locator('.feedback');
const stage = (page: Page) => page.locator('svg[data-stage]');
const coarse = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches);
const focusedName = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');

/** Tab (or Shift+Tab) through the page until the block called `name` has focus; no .focus() calls. */
async function tabTo(page: Page, name: string, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  for (let i = 0; i < 40 && (await focusedName(page)) !== name; i++) await page.keyboard.press(key);
  await expect(stage(page).getByRole('button', { name })).toBeFocused();
}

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
  // The Show me button went with its panel: focus moves on to Next instead of falling to the page.
  await expect(next(page)).toBeFocused();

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

test('→ while the prompt has focus plays the step and leaves focus on Next', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await expect(panel(page).getByRole('heading')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(panel(page)).toHaveCount(0);
  await expect(next(page)).toBeFocused();
});

test('a link to a step opens it without asking', async ({ page }) => {
  await open(page, 3);
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(panel(page)).toHaveCount(0);
});

test('a pick question turns the blocks into buttons, and Tab and Enter pick one', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  const touch = await coarse(page);
  await expect(panel(page)).toContainText(
    touch ? 'Tap a block on the stage.' : 'Click a block on the stage, or use Tab and Enter.',
  );
  await expect(stage(page)).toHaveAttribute('role', 'group');
  // The prompt names the stage while the reader picks.
  const promptId = await panel(page).getByRole('heading').getAttribute('id');
  expect(promptId).toBeTruthy();
  await expect(stage(page)).toHaveAttribute('aria-labelledby', promptId!);
  await expect(stage(page)).not.toHaveAttribute('aria-label');
  const buttons = stage(page).getByRole('button');
  if (touch) {
    // On touch screens focus stays on the prompt; the blocks come before it, so Shift+Tab reaches them.
    await expect(panel(page).getByRole('heading')).toBeFocused();
    await tabTo(page, 'Block 100 on tile 1', 'Shift+Tab');
  } else {
    // With a mouse or keyboard the stage group has focus, not a block; Tab walks the blocks: on to the last, then back.
    await expect(stage(page)).toBeFocused();
    await expect(stage(page)).toHaveAttribute('tabindex', '-1');
    await page.keyboard.press('Tab');
    await expect(stage(page).getByRole('button', { name: 'Block 100 on tile 1' })).toBeFocused();
    const names = await buttons.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const at = names.indexOf('Block 100 on tile 1');
    expect(at).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < names.length - 1; i++) await page.keyboard.press('Tab');
    await expect(buttons.last()).toBeFocused();
    for (let i = names.length - 1; i > at; i--) await page.keyboard.press('Shift+Tab');
    await expect(stage(page).getByRole('button', { name: 'Block 100 on tile 1' })).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(index(page)).toHaveText('Step 5 of 8');
  await expect(feedback(page)).toHaveAttribute('data-feedback', 'right');
  await expect(stage(page)).toHaveAttribute('role', 'img');
  await expect(stage(page)).not.toHaveAttribute('tabindex');
  await expect(stage(page)).not.toHaveAttribute('aria-labelledby');
  await expect(stage(page)).toHaveAttribute('aria-label', /^Isometric drawing/);
  await expect(buttons).toHaveCount(0);
});

test('while picking, only the blocks speak: labels and arrows are hidden from assistive tech', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  for (const layer of ['.iso-labels', '.iso-links', '.iso-floor'])
    await expect(stage(page).locator(layer).first()).toHaveAttribute('aria-hidden', 'true');
  await page.keyboard.press('Escape');
  for (const layer of ['.iso-labels', '.iso-links'])
    await expect(stage(page).locator(layer)).not.toHaveAttribute('aria-hidden');
  // Arrows lie over blocks; while picking they let clicks through to the block below.
  await next(page).click();
  await expect(stage(page).locator('.iso-links')).toHaveCSS('pointer-events', 'none');
});

test('← while a block has focus leaves focus on Next', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  if (await coarse(page)) await tabTo(page, 'Block 100 on tile 1', 'Shift+Tab');
  else {
    await expect(stage(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(stage(page).getByRole('button', { name: 'Block 100 on tile 1' })).toBeFocused();
  }
  await page.keyboard.press('ArrowLeft');
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(panel(page)).toHaveCount(0);
  await expect(next(page)).toBeFocused();
});

test('a wrong pick names the right block', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  await stage(page).getByRole('button', { name: 'Block 180 on tile 4' }).click();
  await expect(feedback(page)).toContainText('Not quite: the answer is Block 100 on tile 1.');
});

test('playing stops at a question', async ({ page }) => {
  await open(page, 2);
  const play = page.locator('.player [data-play]');
  await play.click();
  // Run the play timer to its end instead of waiting 7 s.
  await page.evaluate(() =>
    document
      .querySelector('.player [data-progress]')!
      .getAnimations()
      .forEach((a) => a.finish()),
  );
  await expect(panel(page)).toBeVisible();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(index(page)).toHaveText('Step 2 of 8');
});

test('Play while a question is open shows the step and plays on', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await expect(panel(page)).toBeVisible();
  const play = page.locator('.player [data-play]');
  await play.click();
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(feedback(page)).toHaveCount(0);
  await expect(play).toHaveAttribute('aria-pressed', 'true');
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

test('the finish panel shows the score, and Try again starts over', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page)
    .getByRole('button', { name: /xmax = 741/ })
    .click();
  const score = page.locator('.finish__score');
  await expect(score).toHaveText(/^1 of 2 right · 1 skipped/);

  await open(page, 4);
  await next(page).click();
  await stage(page).getByRole('button', { name: 'Block 180 on tile 4' }).click();
  await expect(score).toHaveText(/^1 of 2 right(?! ·)/);

  await score.getByRole('button', { name: 'Try again' }).click();
  await expect(score).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 1 of 8');
  await expect(page).toHaveURL(/#step-1$/);
  // The button went with the score line: focus moves to Next, not to the page.
  await expect(next(page)).toBeFocused();
});

test('Try again closes an open question and starts at step 1', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page)
    .getByRole('button', { name: /xmax = 741/ })
    .click();
  await open(page, 2);
  await next(page).click();
  await expect(panel(page)).toBeVisible();
  const again = page.locator('.finish__score').getByRole('button', { name: 'Try again' });
  await again.scrollIntoViewIfNeeded();
  await again.click();
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 1 of 8');
});

test('the finish panel shows no score before any answer', async ({ page }) => {
  await open(page, 1);
  await expect(page.locator('.finish__score')).toHaveCount(0);
});

test('the course page shows a score beside a lesson with answers, and Reset clears it', async ({ page }) => {
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await seedAnswers(page, { 'postgres/update-writes-new-row': { 2: true, 4: false } });
  await page.goto('/postgres/');
  const row = page.locator('[data-quiz-item="postgres/update-writes-new-row"]');
  const score = row.locator('.lessons__score');
  // "1/2 right" is drawn in an aria-hidden span; screen readers get the sentence in a .sr-only span instead.
  await expect(score.locator('[aria-hidden="true"]')).toHaveText('1/2 right');
  await expect(score.locator('.sr-only')).toHaveText('1 of 2 questions right');
  await expect(page.locator('.lessons__score')).toHaveCount(1);

  // Every row shares the same tracks once one shows a score, and the score sits left of the check button.
  const plain = page.locator('.lessons__row:not(:has(.lessons__score))').first();
  const tracks = (l: typeof row) => l.evaluate((e) => getComputedStyle(e).gridTemplateColumns);
  expect(await tracks(plain)).toBe(await tracks(row));
  const box = async (l: typeof row) => (await l.boundingBox())!;
  const [s, m] = [await box(score), await box(row.locator('.lessons__mark'))];
  expect(s.x + s.width).toBeLessThanOrEqual(m.x);
  const [a, b] = [await box(row.locator('.lessons__min')), await box(plain.locator('.lessons__min'))];
  expect(Math.abs(a.x + a.width - (b.x + b.width))).toBeLessThan(1);

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset progress' }).click();
  await expect(score).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('system-guru:quiz:v1'))).toBe('{}');
});
