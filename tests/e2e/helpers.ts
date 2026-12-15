import { expect, type Page } from '@playwright/test';

/**
 * Wait until web fonts have loaded and the layout has settled, and fail loudly when they did not load.
 * `document.fonts.ready` can resolve before the browser has even requested a face, so wait for the
 * network to go idle first, then for the fonts, then for two frames.
 */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  // Not document.fonts.check(): it is false when a weight the page never uses was never fetched.
  // Astro's fonts API names each family `<name>-<hash>`, so read the real names from --font-sans and
  // --font-mono (the first family in each list) instead of spelling them out. Exact equality also rejects
  // `<name>-<hash> fallback: Arial`, should optimizedFallbacks be turned on.
  const loaded = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const families = ['--font-sans', '--font-mono'].map((v) =>
      root.getPropertyValue(v).split(',')[0].trim().replace(/["']/g, ''),
    );
    if (families.some((f) => f === '')) return false;
    return families.every((family) =>
      [...document.fonts].some((f) => f.family.replace(/["']/g, '') === family && f.status === 'loaded'),
    );
  });
  expect(loaded, 'fonts not loaded (network?)').toBe(true);
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/**
 * The stage states shared by stage.spec.ts (screenshots and computed styles). Found by scanning every
 * step of every lesson for the smallest set that draws all 14 block kinds and all 3 link kinds.
 */
export const stages = [
  // blocks: live, new, expiring, txn, snapshot; links: ctid, sees
  { slug: 'update-writes-new-row', step: 4 },
  // blocks: header, neutral, key, dead; links: points, sees
  { slug: 'gist-exclusion', step: 5 },
  // blocks: future, chunk, frozen, header
  { slug: 'checkpoints', step: 5 },
  // blocks: header, pointer, live; link: points
  { slug: 'table-pages', step: 1 },
  // blocks: redirect, live; link: points
  { slug: 'vacuum-cleans-up', step: 4 },
];

/**
 * Computed styles, text and rounded boxes for an element and everything under it, in document order.
 * Elements that never render (script, style, noscript, template, link, meta) are skipped with their
 * subtrees. Paths are tag chains without indices, so moving a component does not rename its elements.
 */
export function collectStyles(page: Page, rootSelector: string) {
  return page.evaluate((selector) => {
    const props = [
      'color',
      'background-color',
      'background-image',
      'border-top-color',
      'border-right-color',
      'border-bottom-color',
      'border-left-color',
      'border-top-width',
      'border-radius',
      'outline-color',
      'box-shadow',
      'opacity',
      'fill',
      'stroke',
      'font-family',
      'font-size',
      'font-weight',
      'line-height',
      'letter-spacing',
      'text-transform',
      'text-decoration-line',
      'visibility',
    ];
    const skip = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta']);
    const out: Record<string, unknown>[] = [];
    const origin = document.querySelector(selector)!.getBoundingClientRect();
    const walk = (el: Element, path: string) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const entry: Record<string, unknown> = { path };
      for (const prop of props) entry[prop] = cs.getPropertyValue(prop);
      // Astro's fonts API appends a content hash to each family ("IBM Plex Sans-262d359eb3d95387"). Strip it so
      // an Astro upgrade or a font-config tweak does not fail every snapshot with nothing visible changed.
      entry['font-family'] = (entry['font-family'] as string).replace(/-[0-9a-f]{8,}(?=["',]|$)/g, '');
      // Boxes are measured from the root's top-left corner, so a stage snapshot does not change when layout
      // above the stage moves it. For the page snapshots the root is <body>, which starts at the page origin.
      entry.rect = [Math.round(r.x - origin.x), Math.round(r.y - origin.y), Math.round(r.width), Math.round(r.height)];
      // Own text: each direct text node is collapsed on its own and NOT trimmed, so `<code>x</code> bar` (" bar")
      // and `<code>x</code>bar` ("bar") differ. Nodes are joined with "|". A whitespace-only node is kept as " "
      // only when it sits between two inline-level elements (a real space between words); anywhere else it is
      // indentation, which collapses to nothing visible, and is dropped.
      const inlineLevel = (n: Node | null) => n instanceof Element && getComputedStyle(n).display.startsWith('inline');
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => {
          const collapsed = (n.textContent ?? '').replace(/\s+/g, ' ');
          if (collapsed !== ' ') return collapsed;
          return inlineLevel(n.previousSibling) && inlineLevel(n.nextSibling) ? ' ' : '';
        })
        .filter((t) => t !== '')
        .join('|');
      if (text) entry.text = text;
      out.push(entry);
      for (const child of el.children) {
        const tag = child.tagName.toLowerCase();
        if (!skip.has(tag)) walk(child, `${path}>${tag}`);
      }
    };
    const root = document.querySelector(selector)!;
    walk(root, root.tagName.toLowerCase());
    return out;
  }, rootSelector);
}
