import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

// The header's button; the footer has a second one with the same name.
const openButton = (page: import('@playwright/test').Page) =>
  page.getByRole('banner').getByRole('button', { name: 'Search lessons' });
const box = (page: import('@playwright/test').Page) => page.getByRole('combobox', { name: 'Search lessons' });

test('opens from the header, lists modules for an empty query, and closes with Esc back to the button', async ({
  page,
}) => {
  await page.goto('/');
  await openButton(page).click();
  await expect(page.getByRole('dialog', { name: 'Search lessons' })).toBeVisible();
  await expect(box(page)).toBeFocused();
  // Every module of every live course, in one group per course: 9 PostgreSQL, then 8 each for messaging, Redis,
  // Kubernetes and Observability.
  await expect(page.getByRole('option')).toHaveCount(41);
  const groups = page.getByRole('listbox').getByRole('group');
  await expect(groups).toHaveCount(5);
  await expect(groups.first()).toHaveAccessibleName(/^PostgreSQL/);
  await expect(groups.first().getByRole('option')).toHaveCount(9);
  await expect(groups.nth(1)).toHaveAccessibleName(/^Messaging/);
  await expect(groups.nth(2)).toHaveAccessibleName(/^Redis/);
  await expect(groups.nth(2).getByRole('option')).toHaveCount(8);
  await expect(groups.nth(3)).toHaveAccessibleName(/^Kubernetes/);
  await expect(groups.nth(4)).toHaveAccessibleName(/^Observability/);
  await expect(page.getByRole('option').first()).toContainText('How data sits on disk');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(openButton(page)).toBeFocused();
});

test('⌘K / Ctrl K opens it from anywhere', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(box(page)).toBeFocused();
});

test('⌘K with Shift or Caps Lock (an upper-case K) opens it too', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('ControlOrMeta+Shift+K');
  await expect(box(page)).toBeFocused();
});

test('⌘K inside another text field does nothing', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.id = 'temp-field';
    document.body.prepend(field);
    field.focus();
  });
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('#temp-field')).toBeFocused();
});

test('⌘K while the dialog is open keeps focus in the search field', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close search' })).toBeFocused();
  const prevented = await page.evaluate(
    () =>
      !document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, metaKey: true, bubbles: true, cancelable: true }),
      ),
  );
  expect(prevented).toBe(true);
  await expect(box(page)).toBeFocused();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('typing filters, arrows move, Enter opens the lesson', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  // "vacuum" is in the title of autovacuum-tuning (ranked first) and the summary of vacuum-cleans-up (second).
  await box(page).fill('vacuum');
  const options = page.getByRole('option');
  await expect(options.nth(0)).toHaveAttribute('href', '/postgres/autovacuum-tuning/');
  await expect(options.nth(1)).toHaveAttribute('href', '/postgres/vacuum-cleans-up/');
  const first = await options.nth(0).getAttribute('id');
  const second = await options.nth(1).getAttribute('id');
  await expect(box(page)).toHaveAttribute('aria-activedescendant', first!);
  await page.keyboard.press('ArrowDown');
  await expect(box(page)).toHaveAttribute('aria-activedescendant', second!);
  await page.keyboard.press('ArrowUp');
  await expect(box(page)).toHaveAttribute('aria-activedescendant', first!);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/postgres\/vacuum-cleans-up\/$/);
});

test('picking a module on the course page closes the dialog and goes to the module', async ({ page }) => {
  await page.goto('/postgres/');
  await openButton(page).click();
  await expect(box(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(/\/postgres\/#module-02$/);
  // The page stays on the module: giving focus back to the search button must not scroll it away.
  await page.waitForTimeout(300);
  const top = await page.locator('#module-02').evaluate((m) => m.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(250);
});

test('the no-match and unavailable notes keep a space before the link', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('zzzz-no-such-word');
  await expect(page.locator('[data-search-note]')).toHaveText(/”\.\s+All courses$/);
});

test('picking a module the filter hid shows all lessons again', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/postgres/');
  const chips = page.getByRole('group', { name: 'Show lessons' });
  await chips.getByRole('button', { name: /Done/ }).click();
  await expect(page.locator('#module-02')).toBeHidden();
  await openButton(page).click();
  await page.getByRole('option', { name: /Indexes from the inside/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(/#module-02$/);
  await expect(page.locator('#module-02')).toBeVisible();
  await expect(chips.getByRole('button', { name: /All/ })).toHaveAttribute('aria-pressed', 'true');
});

test('Ctrl/⌘-click on a result opens a new tab and leaves this one alone', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
  await openButton(page).click();
  await box(page).fill('cleans up');
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page
      .getByRole('option')
      .first()
      .click({ modifiers: ['ControlOrMeta'] }),
  ]);
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/\/postgres\/vacuum-cleans-up\/$/);
  // A navigation of this tab would have started by now and dropped the marker.
  await page.waitForTimeout(300);
  expect(page.url()).toMatch(/:\d+\/$/);
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
});

test('hovering a result makes it the selected one', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('vacuum');
  const options = page.getByRole('option');
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
  await options.nth(2).hover();
  await expect(options.nth(2)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await expect(box(page)).toHaveAttribute('aria-activedescendant', (await options.nth(2).getAttribute('id'))!);
});

test('aria-expanded follows whether the list is shown', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await expect(box(page)).toHaveAttribute('aria-expanded', 'true');
  await box(page).fill('zzzz-no-such-word');
  await expect(page.getByText('No lesson matches')).toBeVisible();
  await expect(box(page)).toHaveAttribute('aria-expanded', 'false');
  await box(page).fill('cleans up');
  await expect(box(page)).toHaveAttribute('aria-expanded', 'true');
});

test('while the index loads it says so, and two opens make one request', async ({ page }) => {
  let requests = 0;
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/search.json', async (route) => {
    requests++;
    await gate;
    await route.continue();
  });
  await page.goto('/');
  await openButton(page).click();
  await page.keyboard.press('Escape');
  await openButton(page).click();
  await box(page).fill('cleans up');
  await expect(page.getByRole('dialog').getByText('Loading…')).toBeVisible();
  await expect(page.getByText('No lesson matches')).toBeHidden();
  release();
  await expect(page.getByRole('option').first()).toContainText('Who cleans up old rows');
  expect(requests).toBe(1);
});

test('a failed index says search is unavailable and the next open retries', async ({ page }) => {
  let requests = 0;
  let fail = true;
  await page.route('**/search.json', (route) => {
    requests++;
    return fail ? route.fulfill({ status: 500, body: 'nope' }) : route.continue();
  });
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('cleans up');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Search is unavailable.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'All courses' })).toHaveAttribute('href', '/courses/');
  await expect(page.getByText('No lesson matches')).toBeHidden();
  fail = false;
  const before = requests;
  // Esc first clears a type=search field; the Close button closes in one go.
  await page.getByRole('button', { name: 'Close search' }).click();
  await openButton(page).click();
  await box(page).fill('cleans up');
  await expect(page.getByRole('option').first()).toContainText('Who cleans up old rows');
  expect(requests).toBeGreaterThan(before);
});

test('index text is shown as text, never parsed as markup', async ({ page }) => {
  const entry = {
    n: 1,
    slug: 'a"b',
    href: '/postgres/a"b/',
    course: { id: 'postgres', short: 'PostgreSQL' },
    title: '<b>bold</b> title',
    summary: 's',
    steps: [],
    module: { number: '<i>1</i>', title: "it's <u>m</u>" },
  };
  await page.route('**/search.json', (route) => route.fulfill({ json: [entry] }));
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('title');
  const option = page.getByRole('option').first();
  await expect(option).toContainText('<b>bold</b> title');
  await expect(option).toContainText("Module <i>1</i> · it's <u>m</u>");
  await expect(option).toHaveAttribute('href', '/postgres/a"b/');
  await expect(option.locator('b, i, u')).toHaveCount(0);
});

test('a step-title match shows the step', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  // "unfrozen" appears only in a step title of xid-wraparound, not in any lesson title or summary.
  await box(page).fill('unfrozen');
  await expect(page.getByRole('option').first()).toContainText('Step: Each table tracks its oldest unfrozen row');
});

test('no match says so and links to the courses', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('zzzz-no-such-word');
  await expect(page.getByText('No lesson matches')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'All courses' })).toHaveAttribute(
    'href',
    '/courses/',
  );
});

test('the 404 page offers search', async ({ page }) => {
  await page.goto('/no-such-page/');
  await page.getByRole('main').getByRole('button', { name: 'Search lessons' }).click();
  await expect(box(page)).toBeFocused();
});

test('keys inside the open dialog do not step the lesson behind it', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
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

test('with saved progress, the lesson in progress comes first', async ({ page }) => {
  await seedProgress(page, { 'messaging/consumer-groups': { step: 3, total: 8 } });
  await page.goto('/');
  await openButton(page).click();
  const first = page.getByRole('listbox').getByRole('group').first();
  await expect(first).toHaveAccessibleName(/^Continue/);
  await expect(first.getByRole('option')).toHaveAttribute('href', '/messaging/consumer-groups/');
  await expect(first).toContainText('Step 4 of 8');
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
});

test('results are grouped by course and the matched words are marked', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('replica');
  // One group per course that matched (Kubernetes matches through "ReplicaSet"), each with its best lesson first.
  const messaging = page.getByRole('listbox').getByRole('group', { name: /^Messaging/ });
  await expect(messaging.getByRole('option').first()).toHaveAttribute('href', '/messaging/replication-isr/');
  const redis = page.getByRole('listbox').getByRole('group', { name: /^Redis/ });
  await expect(redis.getByRole('option').first()).toHaveAttribute('href', '/redis/replication/');
  await expect(page.getByRole('listbox').getByRole('group', { name: /^PostgreSQL/ })).toBeVisible();
  const marks = page.getByRole('listbox').locator('mark');
  expect(await marks.count()).toBeGreaterThan(3);
  for (const t of await marks.allTextContents()) expect(t.toLowerCase()).toBe('replica');
});

test('the 404 page guesses the lesson an old address meant', async ({ page }) => {
  // Postgres Guru served lessons at /lessons/<slug>/; the slug finds the lesson in its course now.
  const response = await page.goto('/lessons/wal/');
  expect(response?.status()).toBe(404);
  const guess = page.locator('[data-guess]');
  await expect(guess).toBeVisible();
  await expect(guess.getByRole('link', { name: /Write the diary first/ })).toHaveAttribute('href', '/postgres/wal/');
});

test('the 404 page shows no guess when nothing matches', async ({ page }) => {
  await page.goto('/no-such-page/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page is not here');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-guess]')).toBeHidden();
  await expect(page.getByRole('main').getByRole('link', { name: /PostgreSQL internals/ })).toHaveAttribute(
    'href',
    '/postgres/',
  );
});
