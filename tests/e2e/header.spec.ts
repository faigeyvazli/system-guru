import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

/**
 * The header must stay on one line at every width, with the widest CTA: the longest course name and lesson number
 * ("Continue Observability | Lesson 47"), written into the button after the page sets its own words.
 * The visual projects only cover 375 and 1440; the header steps down at 1100px, 1024px and 640px in between.
 */
const widths = [1440, 1200, 1101, 1100, 1025, 1024, 900, 800, 700, 641, 640, 600, 414, 375, 360];

test('the header stays on one line at every width', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one project is enough: this test sets its own widths');
  await seedProgress(page, { monitoring: { step: 1, total: 8 } });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/postgres/');
    // The page's own words first: saved progress in PostgreSQL lesson 47.
    await expect(page.locator('.site-nav__cta')).toHaveText(/Continue\s+PostgreSQL\s+Lesson 47/);
    const r = await page.evaluate(() => {
      const nav = document.querySelector('.site-nav')!;
      const shown = [...nav.children].filter((c) => c.getBoundingClientRect().width > 0);
      const cta = document.querySelector<HTMLElement>('.site-nav__cta')!;
      cta.querySelector('[data-continue-course]')!.textContent = 'Observability';
      return {
        rows: new Set(shown.map((c) => Math.round(c.getBoundingClientRect().top))).size,
        scrollWidth: document.documentElement.scrollWidth,
        course: cta.innerText.includes('Observability'),
        ctaHeight: Math.round(cta.getBoundingClientRect().height),
        mark: document.querySelector('.brand__mark')!.getBoundingClientRect().width,
        header: document.querySelector('.site-header')!.getBoundingClientRect().height,
      };
    });
    expect(r, `at ${width}px`).toEqual({
      rows: 1,
      scrollWidth: width,
      course: true,
      ctaHeight: 44,
      mark: 24,
      header: 60,
    });
  }
});
