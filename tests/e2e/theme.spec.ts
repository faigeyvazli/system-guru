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
  await page.goto('/postgres/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', now);
});

test('a saved choice is applied before first paint', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('system-guru:theme', 'light'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // No flash: the boot script sits in <head> before every stylesheet, so it runs before the first paint.
  const order = await page.evaluate(() => {
    const nodes = [...document.head.querySelectorAll('script:not([src]):not([type]), link[rel="stylesheet"], style')];
    const boot = nodes.findIndex((n) => n.tagName === 'SCRIPT' && n.textContent?.includes('system-guru:theme'));
    const firstStyle = nodes.findIndex((n) => n.tagName !== 'SCRIPT');
    return { boot, firstStyle };
  });
  expect(order.boot).toBeGreaterThanOrEqual(0);
  expect(order.boot).toBeLessThan(order.firstStyle);
});

test('the toggle is a 44px target with a tooltip on keyboard focus that Escape hides', async ({ page }, info) => {
  await page.goto('/');
  const box = await toggle(page).boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  // The tooltip says what a click does, for sighted users only: no tooltip role, hidden from the a11y tree.
  const tip = page.getByTestId('theme-tip');
  await expect(tip).toHaveAttribute('aria-hidden', 'true');
  await expect(toggle(page)).not.toHaveAttribute('aria-describedby');
  await expect(tip).toHaveCSS('opacity', '0');
  await toggle(page).focus();
  const light = info.project.name.endsWith('-light');
  await expect(tip).toHaveText(light ? 'Switch to dark theme' : 'Switch to light theme', { useInnerText: true });
  await expect(tip).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCSS('opacity', '0');
  await toggle(page).blur();
  await toggle(page).focus();
  await expect(tip).toHaveCSS('opacity', '1');
});

test('the tooltip offers the other theme and changes with each click', async ({ page }) => {
  await page.goto('/');
  const tip = page.getByTestId('theme-tip');
  const pressed = async () => (await toggle(page).getAttribute('aria-pressed')) === 'true';
  for (let i = 0; i < 2; i++) {
    const dark = await pressed();
    await expect(tip).toHaveText(dark ? 'Switch to light theme' : 'Switch to dark theme', { useInnerText: true });
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', String(!dark));
  }
});

test('the icon matches the theme before any script runs', async ({ browser }, info) => {
  const context = await browser.newContext({ ...info.project.use, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  const light = info.project.name.endsWith('-light');
  // Without JS the toggle is hidden, but its icons still follow the OS through CSS alone.
  await expect(page.locator('.theme-toggle')).toBeHidden();
  const shown = await page.evaluate(() =>
    ['moon', 'sun'].filter((n) => getComputedStyle(document.querySelector(`.theme-toggle__${n}`)!).display !== 'none'),
  );
  expect(shown).toEqual([light ? 'sun' : 'moon']);
  await context.close();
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
  await second.goto('/postgres/');
  await toggle(second).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', other);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', String(!startsDark));
});
