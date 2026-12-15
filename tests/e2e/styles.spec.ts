import { expect, test } from '@playwright/test';
import { settle } from './helpers';

/**
 * An exact, rendering-independent check that a refactor kept every colour, font and box.
 * Screenshots tolerate text anti-aliasing noise; this does not: it records computed styles and
 * rounded boxes for every element under <body> and compares the JSON exactly.
 * Task 10 (self-hosted fonts) is expected to change only font-family strings, and possibly boxes if the
 * font metrics differ; that task re-records this snapshot and says why.
 */
const pages = [
  { name: 'home', path: '/' },
  { name: 'lessons', path: '/lessons/' },
  { name: 'lesson', path: '/lessons/update-writes-new-row/' },
];

for (const p of pages) {
  test(`styles are the same: ${p.name}`, async ({ page }) => {
    await page.goto(p.path);
    await settle(page);

    const data = await page.evaluate(() => {
      const props = [
        'color', 'background-color', 'background-image',
        'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
        'border-top-width', 'outline-color', 'box-shadow', 'opacity', 'fill', 'stroke',
        'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing',
      ];
      const out: Record<string, unknown>[] = [];
      const walk = (el: Element, path: string) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const entry: Record<string, unknown> = { path };
        for (const prop of props) entry[prop] = cs.getPropertyValue(prop);
        entry.rect = [Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height)];
        out.push(entry);
        [...el.children].forEach((child, i) => walk(child, `${path}>${child.tagName.toLowerCase()}[${i}]`));
      };
      walk(document.body, 'body');
      return out;
    });

    expect(JSON.stringify(data, null, 1)).toMatchSnapshot(`${p.name}-styles.json`);
  });
}
