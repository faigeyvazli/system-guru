import { expect, test } from '@playwright/test';

const toggle = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Dark theme' });

test('follows the OS with no saved choice', async ({ page }, info) => {
  await page.goto('/');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe(info.project.name.endsWith('-light') ? 'rgb(247, 246, 242)' : 'rgb(11, 15, 20)');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
});

test('the toggle switches theme, says which is on, and is remembered', async ({ page }, info) => {
  await page.goto('/');
  const startsDark = !info.project.name.endsWith('-light');
  await expect(toggle(page)).toHaveAttribute('aria-pressed', String(startsDark));
  await toggle(page).click();
  const now = startsDark ? 'light' : 'dark';
  await expect(page.locator('html')).toHaveAttribute('data-theme', now);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', String(!startsDark));
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
    'content',
    now === 'light' ? '#f7f6f2' : '#0b0f14',
  );
  await page.goto('/lessons/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', now);
});

test('a saved choice is applied before first paint', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('postgres-guru:theme', 'light'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // No flash: the boot script sits in <head> before every stylesheet, so it runs before the first paint.
  const order = await page.evaluate(() => {
    const nodes = [...document.head.querySelectorAll('script:not([src]):not([type]), link[rel="stylesheet"], style')];
    const boot = nodes.findIndex((n) => n.tagName === 'SCRIPT' && n.textContent?.includes('postgres-guru:theme'));
    const firstStyle = nodes.findIndex((n) => n.tagName !== 'SCRIPT');
    return { boot, firstStyle };
  });
  expect(order.boot).toBeGreaterThanOrEqual(0);
  expect(order.boot).toBeLessThan(order.firstStyle);
});

test('the toggle is a 44px target with a visible tooltip on focus', async ({ page }) => {
  await page.goto('/');
  const box = await toggle(page).boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await toggle(page).focus();
  await expect(page.getByRole('tooltip')).toHaveText('Dark theme');
});

const blockers = {
  'the localStorage getter throws': () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  },
  'setItem throws': () => {
    Storage.prototype.setItem = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  },
};
for (const [name, block] of Object.entries(blockers)) {
  test(`the toggle flips both ways when ${name}`, async ({ page }, info) => {
    await page.addInitScript(block);
    await page.goto('/');
    const startsDark = !info.project.name.endsWith('-light');
    const other = startsDark ? 'light' : 'dark';
    await expect(toggle(page)).toHaveAttribute('aria-pressed', String(startsDark));
    await toggle(page).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', String(!startsDark));
    await toggle(page).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', startsDark ? 'dark' : 'light');
    await expect(toggle(page)).toHaveAttribute('aria-pressed', String(startsDark));
  });
}

test('a choice made in another tab applies here', async ({ page, context }, info) => {
  await page.goto('/');
  const startsDark = !info.project.name.endsWith('-light');
  const other = startsDark ? 'light' : 'dark';
  const second = await context.newPage();
  await second.goto('/lessons/');
  await toggle(second).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', other);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', String(!startsDark));
});
