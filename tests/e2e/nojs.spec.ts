import { expect, test } from '@playwright/test';

/** Without JavaScript, controls that need it are hidden, and the lesson's step list still shows. */
test.use({ javaScriptEnabled: false });

const jsOnly = [
  '[data-search-open]',
  '[data-drawer-open]',
  '[data-sql-copy]',
  '[data-filter]',
  '[data-continue-card]',
  '[data-play]',
  '.hero-stage',
  '[data-mark]',
  '[data-courses-menu]',
  '[data-map]',
  '[data-whatif]',
  '[data-practice-js]',
];
const pages = [
  '/',
  '/postgres/',
  '/postgres/update-writes-new-row/',
  '/postgres/vacuum-cleans-up/',
  '/messaging/',
  '/courses/',
  '/practice/',
  '/practice/postgres/',
  '/practice/postgres/alter-table-outage/',
  '/no-such-page/',
];

for (const path of pages) {
  test(`no JS-only controls show without JavaScript: ${path}`, async ({ page }) => {
    await page.goto(path);
    for (const selector of jsOnly) {
      const found = page.locator(selector);
      for (let i = 0; i < (await found.count()); i++) await expect(found.nth(i), selector).toBeHidden();
    }
    // The pages do have these controls; the test would pass vacuously otherwise.
    expect(await page.locator('[data-search-open]').count()).toBeGreaterThan(0);
  });
}

test('the step list shows without JavaScript', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  await expect(page.locator('.steps__btn')).toHaveCount(8);
  for (const button of await page.locator('.steps__btn').all()) await expect(button).toBeVisible();
});

test('without JavaScript each step entry is a link to its own section with the full step', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  const links = page.getByRole('list', { name: 'All steps' }).getByRole('link');
  await expect(links).toHaveCount(8);
  await expect(links.nth(2)).toHaveAttribute('href', '#step-3');
  await links.nth(2).click();
  await expect(page).toHaveURL(/#step-3$/);
  const section = page.locator('#step-3');
  await expect(section).toBeInViewport();
  await expect(section.getByRole('heading', { name: 'UPDATE writes a whole new version' })).toBeVisible();
});

test('without JavaScript every step is readable: title, text, SQL and the state table', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  const steps = page.locator('[data-static-steps] > li');
  await expect(steps).toHaveCount(8);
  await expect(steps.first()).toContainText('Every row has two stamps');
  await expect(steps.first()).toContainText('SELECT ctid, xmin, xmax, * FROM accounts;');
  await expect(steps.first().locator('table')).toBeVisible();
  await expect(steps.last()).toContainText('ROLLBACK leaves a dead row too');
});

test('without JavaScript the interactive narrative and controls are hidden', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  for (const selector of ['[data-narrative]', '.controls', '.kbd-hint', '.player__visual .inspector']) {
    await expect(page.locator(selector).first(), selector).toBeHidden();
  }
});

test('without JavaScript a step with a question prints it, with the answer folded', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  const q = page.locator('#step-3 .static-q');
  // The question is a heading inside its step, after the step's own title.
  await expect(q.getByRole('heading', { level: 4 })).toContainText('What happens on the page?');
  await expect(q.getByRole('heading', { level: 4 })).not.toContainText('step 3');
  const options = q.getByRole('listitem');
  await expect(options).toHaveCount(3);
  // Letters are printed text, so "B: ..." in the answer refers to something that was read out.
  await expect(options.nth(1)).toHaveText(/^B: /);
  const answer = q.locator('details');
  await expect(answer).not.toHaveAttribute('open', '');
  await answer.locator('summary').click();
  await expect(answer).toContainText('B: The old version gets xmax = 741');

  // Step 5 asks which block, from the blocks of step 4: t1-t4, txA and snapB.
  const pick = page.locator('#step-5 .static-q');
  await expect(pick).toContainText('Choose one of these blocks:');
  const items = pick.locator('ul.static-q__options').getByRole('listitem');
  await expect(items).toHaveCount(6);
  await expect(items.filter({ hasText: 'Block 100 on tile 1' })).toHaveCount(1);
  // No item names a state (the legend words give the answer away).
  for (const word of ['dead', 'visible', 'being replaced'])
    await expect(items.filter({ hasText: word })).toHaveCount(0);
  await pick.locator('summary').click();
  await expect(pick.locator('details')).toContainText('Block 100 on tile 1');
  await expect(page.locator('#step-2 .static-q')).toHaveCount(0);
});

test('without JavaScript a what-if lesson says which steps the other value changes', async ({ page }) => {
  await page.goto('/postgres/vacuum-cleans-up/');
  await expect(page.locator('.static-steps__whatif')).toHaveText(
    'With index on balance = yes, steps 2, 4, 5 and 6 differ. Turn on JavaScript to see them.',
  );
});

test('without JavaScript a practice situation prints its whole answer', async ({ page }) => {
  await page.goto('/practice/postgres/alter-table-outage/');
  await expect(page.getByRole('heading', { name: 'A strong answer covers' })).toBeVisible();
  await expect(page.locator('[data-practice-answer]')).toContainText("SET lock_timeout = '2s';");
  // The hint and follow-ups fold and open without a script.
  await page.getByText('Show a hint').click();
  await expect(page.locator('.hint p')).toBeVisible();
});
