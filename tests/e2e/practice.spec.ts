import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { settle } from './helpers';

const URL = '/practice/postgres/alter-table-outage/';

test('the answer stays hidden until asked for, then takes the focus', async ({ page }) => {
  await page.goto(URL);
  const heading = page.getByRole('heading', { name: 'A strong answer covers' });
  await expect(heading).toBeHidden();
  const show = page.getByRole('button', { name: 'Show the answer' });
  await show.focus();
  await page.keyboard.press('Enter');
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(show).toBeHidden();
  // Ticking points counts them.
  await page.getByRole('checkbox').first().check();
  await expect(page.locator('[data-tally]')).toHaveText('You made 1 of 5 points.');
});

test('a mark is saved, shows in the list and filter, and clears when pressed again', async ({ page }) => {
  await page.goto(URL);
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await page.getByRole('button', { name: 'Review again' }).click();
  await expect(page.getByRole('button', { name: 'Review again' })).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/practice/');
  await expect(page.locator('[data-practice-summary]')).toHaveText([
    '0 of 12 got it · 1 to review',
    ...Array(4).fill('Not started'),
  ]);

  await page.goto('/practice/postgres/');
  const rows = page.locator('.row:visible');
  await expect(rows).toHaveCount(12);
  await page.getByRole('button', { name: 'Review again 1' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('A one-line ALTER TABLE took the site down');
  await page.getByRole('button', { name: 'Got it 0' }).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(rows).toHaveCount(12);
  await expect(page.getByRole('button', { name: 'All 12' })).toBeFocused();

  await page.goto(URL);
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await page.getByRole('button', { name: 'Review again' }).click();
  expect(await page.evaluate(() => localStorage.getItem('system-guru:practice:v1'))).toBe('{}');
});

test('no serious accessibility problems with the answer open, and nothing wider than the screen', async ({ page }) => {
  await page.goto(URL);
  await page.getByRole('button', { name: 'Show the answer' }).click();
  for (const s of await page.locator('.situation summary').all()) await s.click();
  await page.getByRole('button', { name: 'Got it' }).click();
  await settle(page);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBe(0);
});

test('each course keeps its own list, and its situations use its own lessons', async ({ page }) => {
  await page.goto('/practice/');
  await page.getByRole('link', { name: 'Messages and events' }).first().click();
  await expect(page).toHaveURL(/\/practice\/messaging\/$/);
  await expect(page.locator('.row')).toHaveCount(12);
  await page.getByRole('link', { name: 'Checkout hangs, although its queue is empty' }).click();
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await expect(page.locator('[data-practice-answer] [data-step-sql-label]')).toHaveText('shell');
  await expect(page.locator('.learn a').first()).toHaveAttribute('href', '/messaging/backpressure/');
});

test('a follow-up question with code reads as one sentence and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/practice/kubernetes/locked-down-namespace/');
  await page.getByRole('button', { name: 'Show the answer' }).click();
  const question = page.locator('.follow summary', { hasText: 'api-dns' });
  await expect(question.locator('> *')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('practice is reachable from the header or footer and the course page', async ({ page }) => {
  await page.goto('/postgres/');
  await page.getByRole('link', { name: 'Practice 12 interview situations' }).click();
  await expect(page).toHaveURL(/\/practice\/postgres\/$/);
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Interview practice' })).toHaveAttribute(
    'href',
    '/practice/',
  );
  const link = page.getByRole('banner').getByRole('link', { name: 'Practice' });
  if ((page.viewportSize()?.width ?? 0) > 860) await expect(link).toHaveAttribute('aria-current', 'true');
  else await expect(link).toBeHidden();
});
