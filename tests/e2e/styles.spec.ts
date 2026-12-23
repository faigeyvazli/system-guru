import { expect, test } from '@playwright/test';
import { collectStyles, settle } from './helpers';

/**
 * An exact, rendering-independent check that a refactor kept every colour, font, text and box.
 * Screenshots tolerate text anti-aliasing noise; this does not: it records computed styles and
 * rounded boxes for every element under <body> and compares the JSON exactly.
 * Task 10 (self-hosted fonts) is expected to change only font-family strings, and possibly boxes if the
 * font metrics differ; that task re-records this snapshot and says why.
 */
const pages = [
  { name: 'home', path: '/' },
  { name: 'courses', path: '/courses/' },
  { name: 'course', path: '/postgres/' },
  { name: 'lesson', path: '/postgres/update-writes-new-row/' },
  { name: 'messaging', path: '/messaging/' },
  { name: 'redis', path: '/redis/' },
  { name: 'kubernetes', path: '/kubernetes/' },
  { name: 'observability', path: '/observability/' },
  { name: 'practice', path: '/practice/postgres/' },
  { name: 'situation', path: '/practice/postgres/alter-table-outage/' },
];

for (const p of pages) {
  test(`styles are the same: ${p.name}`, async ({ page }) => {
    await page.goto(p.path);
    await settle(page);
    const data = await collectStyles(page, 'body');
    expect(JSON.stringify(data, null, 1)).toMatchSnapshot(`${p.name}-styles.json`);
  });
}
