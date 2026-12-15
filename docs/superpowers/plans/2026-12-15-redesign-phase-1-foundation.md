# Redesign Phase 1: Foundation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure Postgres Guru's code (folders, semantic tokens, self-hosted fonts, tests, formatter, site basics) with no visible change, so Phases 2 (visual system) and 3 (pages and UX) can build on it.

**Architecture:** Visual-regression screenshots are captured first, against today's site, and every later task must keep them passing. Pure logic (SQL highlighter, progress, "continue" choice, flat-label fitting, lesson-data rules) gets Vitest unit tests. Styles move to `tokens.css` (semantic variables) + `base.css`, stage colours become `--kind-*` variables in `iso.css`, and components move into `layout/ ui/ home/ lesson/ course/`.

**Tech Stack:** Astro 7.5 (static), TypeScript strict, Vitest, Playwright + @axe-core/playwright, Prettier + prettier-plugin-astro, @astrojs/sitemap, Astro's built-in fonts API (Fontsource provider).

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md` (Phase 1 section).

**One intended visible change:** Task 6 fixes flat labels that overflow their block (today "14-20" in `gist-exclusion` renders clipped as "4-20"). No page in the screenshot baseline is affected.

**Ground rules for every task**

- Work on branch `redesign` (Task 1 creates it). Commit at the end of each task.
- From Task 3 on, run `npm run format` before each commit.
- Never edit files under `tests/e2e/__screenshots__/` except in Task 1 (baseline) — a screenshot diff means the task changed something visible; fix the code, not the baseline.
- If only a `*-styles.json` snapshot fails and its diff only adds or removes entries for a wrapper element whose styles are all defaults and whose box equals its child's, the wrapper is invisible: remove the wrapper, or re-record with `--update-snapshots` and name the wrapper in the commit message. Never re-record for a changed value.
- The dev server may already be running on 4321; Playwright uses `astro preview` on 4322.

---

## File map (end state of Phase 1)

```
astro.config.mjs                 + sitemap integration, + fonts
package.json                     + scripts: test, test:e2e, format, format:check, verify
.prettierrc.json, .prettierignore  new
vitest.config.ts                 new
playwright.config.ts             new
tests/
  unit/sql.test.ts               new
  unit/progress.test.ts          new
  unit/continue.test.ts          new
  unit/stage-label.test.ts       new
  unit/lessons.test.ts           new (lesson-data checker)
  e2e/visual.spec.ts, styles.spec.ts, stage.spec.ts, helpers.ts   new (screenshot and computed-style baselines)
  e2e/a11y.spec.ts               new (axe + keyboard)
src/
  styles/tokens.css              new: semantic variables
  styles/base.css                new: reset, elements, utilities, buttons, links (from global.css)
  styles/global.css              deleted
  styles/iso.css                 rewritten: --stage-* and --kind-* variables, swatch shares block vars
  lib/continue.ts                new: pickContinue + mountContinueButtons (from Base.astro script)
  lib/iso/stage.ts               + export solid/Solid, + flatLabelSize, label font fitting
  layouts/Base.astro             html shell, <Font>, canonical, header/footer components
  components/
    layout/SiteHeader.astro      new (from Base.astro)
    layout/SiteFooter.astro      new (from Base.astro)
    ui/Icon.astro                moved
    ui/PlayButton.astro          new (shared by hero and player)
    home/HeroStage.astro         moved
    home/hero-scene.ts           moved
    lesson/LessonPlayer.astro    moved, slimmed
    lesson/Inspector.astro       new (from LessonPlayer)
    lesson/SqlBlock.astro        new (from LessonPlayer)
    lesson/StepList.astro        new (from LessonPlayer)
    lesson/LessonHeader.astro    new (from pages/lessons/[slug].astro)
    lesson/LessonEnd.astro       new (from pages/lessons/[slug].astro)
    course/LessonRow.astro       new (from pages/lessons/index.astro)
  pages/404.astro                new
  lessons/gist-exclusion.ts      leaf/root entries widened so labels fit
CLAUDE.md, .claude/skills/new-lesson/SKILL.md   paths and commands updated
```

---

### Task 1: Branch, Playwright, and the screenshot baseline

**Files:**
- Create: `playwright.config.ts`, `tests/e2e/visual.spec.ts`, `tests/e2e/styles.spec.ts`, `tests/e2e/stage.spec.ts`, `tests/e2e/helpers.ts`
- Modify: `package.json`, `.gitignore`

- [ ] **Step 1: Create the branch**

```bash
git checkout -b redesign
```

- [ ] **Step 2: Install Playwright and its Chromium build**

```bash
npm install --save-dev @playwright/test@^1 @axe-core/playwright@^4
npx playwright install chromium
```

Expected: both packages in `devDependencies`; Chromium downloaded (about 150 MB, into the Playwright cache, not the repo).

- [ ] **Step 3: Write `playwright.config.ts`**

```ts
import { defineConfig } from '@playwright/test';

/** Runs against the built site (`astro preview` on 4322) so the dev server on 4321 can keep running. */
export default defineConfig({
  testDir: 'tests/e2e',
  // Baselines were rendered on macOS with Playwright's Chromium; a Linux CI run needs its own.
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  // Tight on purpose: the same machine and the same Chromium render pixel-identically, and Phase 1
  // refactors colours, so a small hex change must fail.
  expect: { toHaveScreenshot: { maxDiffPixels: 50, threshold: 0.05, animations: 'disabled' } },
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4322',
    browserName: 'chromium',
    // No autoplay and zero-length stage tweens: screenshots are deterministic.
    reducedMotion: 'reduce',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    {
      name: 'mobile',
      use: { viewport: { width: 375, height: 812 }, hasTouch: true },
      testIgnore: /stage\.spec\.ts/,
    },
  ],
  webServer: {
    command: 'npm run build && npx astro preview --port 4322 --ignore-lock',
    url: 'http://localhost:4322',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
```

- [ ] **Step 4: Write the helpers and the three specs**

`tests/e2e/helpers.ts` holds the font wait (a bare `document.fonts.ready` can resolve before a face is requested, which made text wrap differently between runs), the list of stage states (found by scanning every step of every lesson for the smallest set that draws all 14 block kinds and all 3 link kinds) and the style walker (it skips elements that never render and uses index-free paths, so moving a component does not rename elements):

```ts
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
  const loaded = await page.evaluate(() =>
    ['IBM Plex Sans', 'JetBrains Mono'].every((family) =>
      [...document.fonts].some((f) => f.family.replace(/"/g, '') === family && f.status === 'loaded'),
    ),
  );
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
      'color', 'background-color', 'background-image',
      'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
      'border-top-width', 'border-radius', 'outline-color', 'box-shadow', 'opacity', 'fill', 'stroke',
      'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing',
      'text-transform', 'text-decoration-line', 'visibility',
    ];
    const skip = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta']);
    const out: Record<string, unknown>[] = [];
    const walk = (el: Element, path: string) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const entry: Record<string, unknown> = { path };
      for (const prop of props) entry[prop] = cs.getPropertyValue(prop);
      entry.rect = [Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height)];
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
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
```

`tests/e2e/visual.spec.ts`: full-page screenshots on both projects.

```ts
import { expect, test } from '@playwright/test';
import { settle } from './helpers';

/**
 * Screenshot baseline taken before the Phase 1 restructure. Phase 1 must not change these pages.
 * Phases 2 and 3 change the look on purpose and refresh the baseline with --update-snapshots.
 */
const pages = [
  { name: 'home', path: '/' },
  { name: 'lessons', path: '/lessons/' },
  { name: 'lesson', path: '/lessons/update-writes-new-row/' },
];

for (const p of pages) {
  test(`looks the same: ${p.name}`, async ({ page }) => {
    await page.goto(p.path);
    await settle(page);
    // Text anti-aliasing on these long pages differs between runs on the same machine (glyph shapes are
    // identical). Measured with a budget of 0 over 5 runs: up to 9870 pixels (mobile lessons page). Twice
    // that is above 15000, so the budget is capped at 15000, wider than for the stage shots.
    // The per-pixel colour threshold stays at 0.05 from the config; colours are guarded exactly by the style snapshots.
    await expect(page).toHaveScreenshot(`${p.name}.png`, { fullPage: true, maxDiffPixels: 15000 });
  });
}
```

`tests/e2e/styles.spec.ts`: computed styles, text and rounded boxes for every element under `body`, compared exactly, so a colour or font change outside the stage cannot hide in the loose full-page pixel budget.

```ts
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
  { name: 'lessons', path: '/lessons/' },
  { name: 'lesson', path: '/lessons/update-writes-new-row/' },
];

for (const p of pages) {
  test(`styles are the same: ${p.name}`, async ({ page }) => {
    await page.goto(p.path);
    await settle(page);
    const data = await collectStyles(page, 'body');
    expect(JSON.stringify(data, null, 1)).toMatchSnapshot(`${p.name}-styles.json`);
  });
}
```

`tests/e2e/stage.spec.ts`: the stage SVG at five states, as a screenshot and as an exact style snapshot (desktop only).

```ts
import { expect, test } from '@playwright/test';
import { collectStyles, settle, stages } from './helpers';

/**
 * The stage SVG at chosen steps (see `stages` in helpers.ts), so every block kind and link kind is
 * drawn at least once. Each state gets a screenshot and an exact computed-style snapshot, which
 * catches a changed stage hex that a pixel threshold could miss. Desktop only (see playwright.config.ts).
 */
for (const s of stages) {
  test(`stage looks the same: ${s.slug} step ${s.step}`, async ({ page }) => {
    await page.goto(`/lessons/${s.slug}/#step-${s.step}`);
    await settle(page);
    await expect(page.locator('[data-stage]').first()).toHaveScreenshot(`stage-${s.slug}-${s.step}.png`);
    const data = await collectStyles(page, '[data-stage]');
    expect(JSON.stringify(data, null, 1)).toMatchSnapshot(`stage-${s.slug}-${s.step}-styles.json`);
  });
}
```

- [ ] **Step 5: Add the script and ignore Playwright output**

In `package.json` `scripts`, add:

```json
"test:e2e": "playwright test"
```

Append to `.gitignore`:

```
test-results/
playwright-report/
```

- [ ] **Step 6: Record the baseline**

```bash
npx playwright test --update-snapshots
```

Expected: 17 passed, none skipped. `tests/e2e/__screenshots__/desktop/` gets 8 PNGs and 8 style JSON files; `mobile/` gets 3 PNGs and 3 style JSON files. Open `tests/e2e/__screenshots__/mobile/lesson.png` and check it shows the lesson title, stage and "Step 1 of 8".

- [ ] **Step 7: Run once more without updating**

Run: `npx playwright test`
Expected: 17 passed (the baseline is stable). Run it a few times; it must not flake.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json .gitignore playwright.config.ts tests/e2e
git commit -m "Add Playwright with a screenshot baseline of home, lessons and a lesson"
```

---

> From here on, every task's "screenshots pass" means the whole `npx playwright test` run: `visual.spec.ts`, `styles.spec.ts` and `stage.spec.ts` must all pass.

### Task 2: Vitest and characterization tests for the SQL highlighter

**Files:**
- Create: `vitest.config.ts`, `tests/unit/sql.test.ts`
- Modify: `package.json`

- [ ] **Step 1: Install Vitest**

```bash
npm install --save-dev vitest@^3
```

- [ ] **Step 2: Write `vitest.config.ts`**

```ts
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
```

- [ ] **Step 3: Add the script**

In `package.json` `scripts`, add `"test": "vitest run"`.

- [ ] **Step 4: Write `tests/unit/sql.test.ts`**

These pin today's output (checked against the current `highlightSql`).

```ts
import { describe, expect, it } from 'vitest';
import { highlightSql } from '@/lib/sql';

const kw = (s: string) => `<span class="tok-kw">${s}</span>`;
const num = (s: string) => `<span class="tok-num">${s}</span>`;
const str = (s: string) => `<span class="tok-str">${s}</span>`;
const com = (s: string) => `<span class="tok-com">${s}</span>`;

describe('highlightSql', () => {
  it('marks keywords, numbers, strings and a trailing comment', () => {
    expect(highlightSql("SELECT 1 FROM t WHERE a = 'x' -- note")).toBe(
      `${kw('SELECT')} ${num('1')} ${kw('FROM')} t ${kw('WHERE')} a = ${str("'x'")} ${com('-- note')}`,
    );
  });

  it('escapes HTML inside strings', () => {
    expect(highlightSql("insert into t values (1, 'a<b');")).toBe(
      `${kw('insert')} ${kw('into')} t ${kw('values')} (${num('1')}, ${str("'a&lt;b'")});`,
    );
  });

  it('leaves digits inside identifiers alone', () => {
    expect(highlightSql('SELECT name FROM tbl2')).toBe(`${kw('SELECT')} name ${kw('FROM')} tbl2`);
  });

  it('keeps line breaks', () => {
    expect(highlightSql('UPDATE accounts SET balance = 180 WHERE id = 1;\nCOMMIT;')).toBe(
      `${kw('UPDATE')} accounts ${kw('SET')} balance = ${num('180')} ${kw('WHERE')} id = ${num('1')};\n${kw('COMMIT')};`,
    );
  });
});
```

- [ ] **Step 5: Run**

Run: `npm test`
Expected: 4 passed.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json vitest.config.ts tests/unit/sql.test.ts
git commit -m "Add Vitest with tests for the SQL highlighter"
```

---

### Task 3: Prettier

**Files:**
- Create: `.prettierrc.json`, `.prettierignore`
- Modify: `package.json`, every formatted file

- [ ] **Step 1: Install**

```bash
npm install --save-dev prettier@^3 prettier-plugin-astro@^0.14
```

- [ ] **Step 2: Write `.prettierrc.json`**

```json
{
  "singleQuote": true,
  "printWidth": 120,
  "plugins": ["prettier-plugin-astro"],
  "overrides": [{ "files": "*.astro", "options": { "parser": "astro" } }]
}
```

- [ ] **Step 3: Write `.prettierignore`**

```
dist/
.astro/
node_modules/
package-lock.json
docs/
.claude/
tests/e2e/__screenshots__/
# Lesson data is hand-aligned (one block per line, grouped arrays); Prettier would reflow it.
src/lessons/
```

- [ ] **Step 4: Add scripts**

In `package.json` `scripts`, add:

```json
"format": "prettier --write .",
"format:check": "prettier --check ."
```

- [ ] **Step 5: Format and check nothing changed on screen**

```bash
npm run format
npm run check
npm test
npx playwright test
```

Expected: `astro check` 0 errors; 4 unit tests pass; the Playwright suite passes (screenshots and styles). If a screenshot fails, Prettier changed whitespace between inline elements in an `.astro` file: open the diff image in `test-results/`, find the element, and wrap the affected inline run in `<!-- prettier-ignore -->` above it, then re-run.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "Add Prettier and format the code (lesson data excluded)"
```

---

### Task 4: Tests for saved progress

**Files:**
- Create: `tests/unit/progress.test.ts`

`progress.ts` touches `localStorage` and `window`; the test stubs both. No production change.

- [ ] **Step 1: Write the test**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearProgress, lessonProgress, PROGRESS_EVENT, readProgress, saveStep } from '@/lib/progress';

const KEY = 'postgres-guru:progress:v1';

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

let storage: ReturnType<typeof fakeStorage>;
let events: number;

beforeEach(() => {
  storage = fakeStorage();
  events = 0;
  const win = new EventTarget();
  win.addEventListener(PROGRESS_EVENT, () => events++);
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', win);
});

describe('progress', () => {
  it('is empty with nothing saved', () => {
    expect(readProgress()).toEqual({});
  });

  it('saves the step, the furthest step and the total', () => {
    saveStep('wal', 2, 8);
    expect(lessonProgress('wal')).toMatchObject({ step: 2, max: 2, total: 8, done: false });
    expect(events).toBe(1);
  });

  it('keeps the furthest step when going back', () => {
    saveStep('wal', 5, 8);
    saveStep('wal', 1, 8);
    expect(lessonProgress('wal')).toMatchObject({ step: 1, max: 5 });
  });

  it('marks a lesson done on its last step, and it stays done', () => {
    saveStep('wal', 7, 8);
    saveStep('wal', 0, 8);
    expect(lessonProgress('wal')?.done).toBe(true);
  });

  it('does not write when nothing changed', () => {
    saveStep('wal', 3, 8);
    saveStep('wal', 3, 8);
    expect(events).toBe(1);
  });

  it('drops entries that are not ours', () => {
    storage.setItem(KEY, JSON.stringify({ ok: { step: 1, max: 1, total: 6, done: false, at: 1 }, bad: { step: 'x' } }));
    expect(Object.keys(readProgress())).toEqual(['ok']);
  });

  it('survives corrupt JSON', () => {
    storage.setItem(KEY, '{not json');
    expect(readProgress()).toEqual({});
  });

  it('clears everything', () => {
    saveStep('wal', 3, 8);
    clearProgress();
    expect(readProgress()).toEqual({});
    expect(events).toBe(2);
  });
});
```

- [ ] **Step 2: Run**

Run: `npm test -- tests/unit/progress.test.ts`
Expected: 8 passed (these describe existing behaviour; a failure means the test is wrong — re-read `src/lib/progress.ts`, fix the test).

- [ ] **Step 3: Commit**

```bash
npm run format
git add tests/unit/progress.test.ts
git commit -m "Add tests for saved lesson progress"
```

---

### Task 5: Move the "Continue lesson N" logic out of Base.astro

**Files:**
- Create: `src/lib/continue.ts`, `tests/unit/continue.test.ts`
- Modify: `src/layouts/Base.astro` (the `<script>` block, lines 77–99 of the original file)

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { pickContinue } from '@/lib/continue';
import type { LessonProgress } from '@/lib/progress';

const order = [
  { slug: 'a', n: 1 },
  { slug: 'b', n: 2 },
  { slug: 'c', n: 3 },
];
const p = (at: number, done = false): LessonProgress => ({ step: 1, max: 1, total: 8, done, at });

describe('pickContinue', () => {
  it('returns nothing without saved progress', () => {
    expect(pickContinue(order, {})).toBeUndefined();
  });

  it('returns the started lesson', () => {
    expect(pickContinue(order, { b: p(10) })).toEqual({ slug: 'b', n: 2 });
  });

  it('prefers the unfinished lesson opened most recently', () => {
    expect(pickContinue(order, { a: p(10), c: p(20) })).toEqual({ slug: 'c', n: 3 });
  });

  it('skips finished lessons and falls back to the first unfinished one', () => {
    expect(pickContinue(order, { a: p(30, true) })).toEqual({ slug: 'b', n: 2 });
  });

  it('returns nothing when every lesson is done', () => {
    expect(pickContinue(order, { a: p(1, true), b: p(2, true), c: p(3, true) })).toBeUndefined();
  });

  it('starts at lesson 1 when only unknown lessons were saved', () => {
    expect(pickContinue(order, { removed: p(5) })).toEqual({ slug: 'a', n: 1 });
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- tests/unit/continue.test.ts`
Expected: FAIL, cannot resolve `@/lib/continue`.

- [ ] **Step 3: Write `src/lib/continue.ts`**

```ts
import { type ProgressStore, watchProgress } from './progress';

export interface OrderEntry {
  slug: string;
  /** 1-based lesson number across the course. */
  n: number;
}

/**
 * The lesson a "Continue" button should open: the unfinished lesson opened most recently, else the first
 * unfinished one. Undefined when nothing is saved or every lesson is done (the button keeps its default).
 */
export function pickContinue(order: OrderEntry[], store: ProgressStore): OrderEntry | undefined {
  if (Object.keys(store).length === 0) return undefined;
  const open = order.filter((l) => !store[l.slug]?.done);
  const started = open.filter((l) => store[l.slug]).sort((a, b) => store[b.slug].at - store[a.slug].at);
  return started[0] ?? open[0];
}

/** Point every [data-continue] link at pickContinue's lesson, and keep it current as progress changes. */
export function mountContinueButtons(order: OrderEntry[]) {
  const buttons = [...document.querySelectorAll<HTMLAnchorElement>('[data-continue]')].map((a) => {
    const label = a.querySelector<HTMLElement>('[data-continue-label]') ?? a;
    return { a, label, href: a.getAttribute('href') ?? '/', text: label.textContent ?? '' };
  });
  if (!buttons.length || !order.length) return;
  watchProgress((store) => {
    const target = pickContinue(order, store);
    for (const b of buttons) {
      b.a.href = target ? `/lessons/${target.slug}/` : b.href;
      b.label.textContent = target ? `Continue lesson ${target.n}` : b.text;
    }
  });
}
```

- [ ] **Step 4: Run the test**

Run: `npm test -- tests/unit/continue.test.ts`
Expected: 6 passed.

- [ ] **Step 5: Use it in `src/layouts/Base.astro`**

Replace the whole client `<script>` block (from `<script>` with `import { watchProgress }` to its `</script>`) with:

```astro
<script>
  import { mountContinueButtons } from '@/lib/continue';

  mountContinueButtons(JSON.parse(document.getElementById('lesson-order')?.textContent ?? '[]'));
</script>
```

- [ ] **Step 6: Check**

```bash
npm run check
npm run test
npx playwright test
```

Expected: 0 errors; all unit tests pass; the Playwright suite passes (screenshots and styles). Then in the dev server (http://localhost:4321) open a lesson, step once, go home: the header button reads "Continue lesson N".

- [ ] **Step 7: Commit**

```bash
npm run format
git add src/lib/continue.ts tests/unit/continue.test.ts src/layouts/Base.astro
git commit -m "Move the continue-lesson choice into lib/continue.ts with tests"
```

---

### Task 6: Fit flat labels to their block

Today a flat label is always 14px bold mono. On a default block (0.72 units wide, 26.5 local px after margin) 4 characters already overflow by a few px and "14-20" in `gist-exclusion` is clipped to "4-20". Fix: shrink the font to fit, never below 10px, and test that every lesson's labels fit at ≥ 10px.

Geometry: a flat label's matrix `matrix(0.8 0.4 -0.8 0.4 …)` lays text along the x axis; one grid unit along x is 40 local units. JetBrains Mono advances 0.6 em per character.

**Files:**
- Create: `tests/unit/stage-label.test.ts`
- Modify: `src/lib/iso/stage.ts` (lines 26–53 `Solid`/`solid`, lines 226–253 `shape`)
- Modify: `src/lessons/gist-exclusion.ts` (lines 16–26)

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { FLAT_LABEL_MAX, flatLabelSize, solid } from '@/lib/iso/stage';

describe('flatLabelSize', () => {
  it('keeps short labels at full size', () => {
    expect(flatLabelSize(0.72, 3)).toBe(FLAT_LABEL_MAX);
    expect(flatLabelSize(9.72, 10)).toBe(FLAT_LABEL_MAX);
  });

  it('shrinks a label that would overflow the top face', () => {
    expect(flatLabelSize(0.72, 4)).toBe(11);
    expect(flatLabelSize(0.72, 5)).toBe(8.8);
    expect(flatLabelSize(0.86, 5)).toBe(10.5);
  });

  it('handles an empty label', () => {
    expect(flatLabelSize(0.72, 0)).toBe(FLAT_LABEL_MAX);
  });
});

describe('solid', () => {
  it('fills in default sizes', () => {
    expect(solid({ id: 'a', x: 0, y: 0, kind: 'live' })).toMatchObject({ w: 0.72, d: 0.72, h: 0.6, z: 0 });
    expect(solid({ id: 'p', x: 0, y: 0, kind: 'pointer' }).h).toBe(0.08);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- tests/unit/stage-label.test.ts`
Expected: FAIL, `flatLabelSize` / `solid` not exported.

- [ ] **Step 3: Implement in `src/lib/iso/stage.ts`**

Change `interface Solid` to `export interface Solid` and `function solid(` to `export function solid(`. Add a doc comment above `solid`:

```ts
/** A block with every size filled in (defaults 0.72 × 0.72 × 0.6, flat kinds 0.08 tall). */
```

After `const depth = …` (line 55) add:

```ts
/** Local SVG units per grid unit along a flat label's baseline (the x axis under the label's matrix). */
const FLAT_UNIT = 40;
export const FLAT_LABEL_MAX = 14;
/** Smallest size a lesson may rely on; tests/unit/lessons.test.ts enforces it for every flat label. */
export const FLAT_LABEL_MIN = 10;

/** Font size (px) that fits `chars` mono characters (0.6 em each) on a top face `w` units wide, with 8% margin. */
export function flatLabelSize(w: number, chars: number) {
  if (chars === 0) return FLAT_LABEL_MAX;
  const fit = (w * FLAT_UNIT * 0.92) / (chars * 0.6);
  return Math.min(FLAT_LABEL_MAX, Math.round(fit * 10) / 10);
}
```

In `shape()`, after `node.label.classList.toggle('iso-label--flat', flat);` add:

```ts
    // Inline size beats the 14px in iso.css; cleared for upright labels.
    node.label.style.fontSize = flat ? `${flatLabelSize(w, (s.label ?? '').length)}px` : '';
```

- [ ] **Step 4: Run the test**

Run: `npm test -- tests/unit/stage-label.test.ts`
Expected: 4 passed.

- [ ] **Step 5: Widen the GiST entries so "14-20" fits at ≥ 10px**

In `src/lessons/gist-exclusion.ts`, after the `LEAF_B` line add:

```ts
/** Index entries are a little wider than a default tuple (0.86, centred on the tile) so "14-20" fits on top. */
const wide = (b: Block): Block => ({ ...b, x: b.x - 0.07, w: 0.86 });
```

and wrap every `tup(…)` inside `root()` and `leaves()` in `wide(…)`, e.g.:

```ts
const root = (focus: string[] = [], dim: string[] = []): Block[] => [
  wide(tup('r1', 1, dim.includes('r1') ? 'neutral' : 'header', '1-8', { ...ROOT, focus: focus.includes('r1') })),
  wide(tup('r2', 2, dim.includes('r2') ? 'neutral' : 'header', '9-20', { ...ROOT, focus: focus.includes('r2') })),
];
const leaves = (focus: string[] = [], dim: string[] = []): Block[] => [
  wide(tup('a1', 1, dim.includes('a1') ? 'neutral' : 'key', '1-3', { ...LEAF_A, focus: focus.includes('a1') })),
  wide(tup('a2', 2, dim.includes('a2') ? 'neutral' : 'key', '4-6', { ...LEAF_A, focus: focus.includes('a2') })),
  wide(tup('b1', 1, dim.includes('b1') ? 'neutral' : 'key', '9-12', { ...LEAF_B, focus: focus.includes('b1') })),
  wide(tup('b2', 2, dim.includes('b2') ? 'neutral' : 'key', '14-20', { ...LEAF_B, focus: focus.includes('b2') })),
];
```

Also wrap `candidate`'s `tup(…)` in `wide(…)` so the new booking lines up with its neighbours.

- [ ] **Step 6: Check in the browser**

Open http://localhost:4321/lessons/gist-exclusion/#step-1 at 1440 wide. Expected: all four leaf labels and both root labels are fully readable ("14-20", "9-12" not clipped or covered). Step through to step 8: the candidate block lines up with the leaves. Then open http://localhost:4321/lessons/row-layout/ and check "created_at" and "header" are unchanged.

- [ ] **Step 7: Check nothing in the baseline moved**

```bash
npm run check
npx playwright test
```

Expected: 0 errors; the Playwright suite passes (screenshots and styles) (baseline pages use ≤ 3-character labels).

- [ ] **Step 8: Commit**

```bash
npm run format
git add src/lib/iso/stage.ts tests/unit/stage-label.test.ts src/lessons/gist-exclusion.ts
git commit -m "Shrink flat stage labels to fit their block; widen GiST entries"
```

---

### Task 7: Lesson-data checker

Encodes the CLAUDE.md lesson rules as tests over every registered lesson.

**Files:**
- Create: `tests/unit/lessons.test.ts`

- [ ] **Step 1: Write the test**

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';
import { FLAT_LABEL_MIN, flatLabelSize, solid } from '@/lib/iso/stage';

const curriculum = readFileSync(new URL('../../docs/curriculum.md', import.meta.url), 'utf8');
/** Slugs of the `live` rows in docs/curriculum.md, in file order. */
const liveSlugs = [...curriculum.matchAll(/^\|\s*\d+\s*\|[^\n]*?\|\s*`([a-z0-9-]+)`\s*\|\s*live\s*\|/gm)].map(
  (m) => m[1],
);

describe('the lesson registry', () => {
  it('matches the live rows of docs/curriculum.md, in order', () => {
    expect(lessons.map((l) => l.slug)).toEqual(liveSlugs);
  });

  it('has unique slugs', () => {
    expect(new Set(lessons.map((l) => l.slug)).size).toBe(lessons.length);
  });

  it('keeps lessons in module order', () => {
    const order = lessons.map((l) => modules.findIndex((m) => m.id === l.module));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe.each(lessons.map((l) => [l.slug, l] as const))('%s', (_slug, lesson) => {
  const { steps, inspector } = lesson.scene;

  it('belongs to a known module', () => {
    expect(modules.map((m) => m.id)).toContain(lesson.module);
  });

  it('has 6 to 10 steps', () => {
    expect(steps.length).toBeGreaterThanOrEqual(6);
    expect(steps.length).toBeLessThanOrEqual(10);
  });

  it.each(steps.map((s, i) => [i + 1, s] as const))('step %i is consistent', (_n, step) => {
    const ids = step.blocks.map((b) => b.id);
    expect(new Set(ids).size, 'block ids are unique within a step').toBe(ids.length);

    for (const link of step.links ?? []) {
      expect(ids, `link ${link.id} starts at a block on stage`).toContain(link.from);
      expect(ids, `link ${link.id} ends at a block on stage`).toContain(link.to);
    }

    if (inspector) {
      for (const row of step.rows ?? []) {
        expect(row.cells.length, `row ${JSON.stringify(row.cells)} has one cell per column`).toBe(
          inspector.columns.length,
        );
      }
    }

    for (const b of step.blocks) {
      const s = solid(b);
      if (s.h < 1 && b.label) {
        expect(flatLabelSize(s.w, b.label.length), `label "${b.label}" on ${b.id} fits at ≥ 10px`).toBeGreaterThanOrEqual(
          FLAT_LABEL_MIN,
        );
      }
    }
  });
});
```

- [ ] **Step 2: Run**

Run: `npm test -- tests/unit/lessons.test.ts`
Expected: all pass (checked before writing this plan: registry and curriculum match, 47 lessons, the only failing label was "14-20", fixed in Task 6). If a label fails, widen that block in its lesson file as in Task 6 Step 5, or shorten the label, and re-run.

- [ ] **Step 3: Prove the checker catches a bad label**

Temporarily change `'14-20'` in `src/lessons/gist-exclusion.ts` to `'14-200'`, run `npm test -- tests/unit/lessons.test.ts`, expect FAIL naming `label "14-200" on b2`. Revert the change and re-run: PASS.

- [ ] **Step 4: Commit**

```bash
npm run format
git add tests/unit/lessons.test.ts
git commit -m "Check every lesson against the CLAUDE.md lesson rules"
```

---

### Task 8: Semantic tokens and base styles

Split `src/styles/global.css` into `tokens.css` (variables only) and `base.css` (everything else), rename variables to semantic names, and replace the raw colours left in components.

Rename map (old → new): `--ink-2 → --text-2`, `--ink → --text`, `--muted → --text-muted`, `--teal-ink → --accent-ink`, `--teal → --accent`, `--amber → --warn`, `--rose → --danger`, `--sky → --info`, `--lime → --chunk`, `--orange → --key`.

**Files:**
- Create: `src/styles/tokens.css`, `src/styles/base.css`
- Delete: `src/styles/global.css`
- Modify: every `.astro` and `.css` file under `src/` that uses the old names; `src/layouts/Base.astro` import

- [ ] **Step 1: Write `src/styles/tokens.css`**

```css
/*
 * Design tokens. Components use only these names (and the stage variables in iso.css).
 * Phase 1 keeps today's dark values; Phase 2 adds [data-theme='light'].
 * Fonts: --font-sans and --font-mono are defined by Astro's fonts API (astro.config.mjs, Task 10).
 */
:root {
  color-scheme: dark;

  /* Surfaces, back to front */
  --bg: #090e18;
  --bg-raise: #0d1422;
  --surface: #111a2b;
  --surface-2: #162136;
  --code-bg: #070b14;
  --line: #1d2940;
  --line-strong: #2a3a58;
  /* Dot grid and glow behind stages */
  --grid-dot: #94a3b8;

  /* Text */
  --text: #e8eef7;
  --text-2: #b9c4d4;
  --text-muted: #8d9ab0;

  /* Accent: links, primary button, current step */
  --accent: #5eead4;
  --accent-hover: #8ff3e3;
  --accent-ink: #042f2a;

  /* Signals (row states, links on the stage, SQL tokens) */
  --warn: #fbbf24;
  --danger: #fb7185;
  --info: #7dd3fc;
  --chunk: #bef264;
  --key: #fdba74;
  --frozen: #dbeafe;
  --tok-str: #a7f3d0;
  --tok-com: #64748b;

  /* Type scale */
  --step--1: 0.8125rem;
  --step-0: 1rem;
  --step-1: 1.125rem;
  --step-2: 1.375rem;
  --step-3: clamp(1.75rem, 1.2rem + 1.8vw, 2.375rem);
  --step-4: clamp(2.25rem, 1.3rem + 3.4vw, 3.75rem);

  /* Shape and layout */
  --r-1: 3px;
  --r-2: 6px;
  --gutter: clamp(16px, 4vw, 40px);
  --header-h: 60px;

  /* Motion */
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --t-fast: 140ms;
  --t-med: 240ms;
}
```

Note: `--font-sans` / `--font-mono` are not in this file. Until Task 10 adds them via the fonts API, keep them working by adding these two lines at the end of the `:root` block in this task, and delete them in Task 10:

```css
  --font-sans: 'IBM Plex Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace;
```

- [ ] **Step 2: Create `src/styles/base.css`**

```bash
git mv src/styles/global.css src/styles/base.css
```

Then in `src/styles/base.css`: delete the header comment and the whole `:root { … }` block (original lines 1–46), and put this comment at the top:

```css
/*
 * Base styles: reset, elements, utilities, buttons and links. Variables come from tokens.css.
 * Rules kept from the taste skill: no violet, equal edges, one button pair,
 * every control answers hover and press, nothing fades in on scroll, reduced motion rests.
 */
```

In the same file replace `.btn--primary:hover { background: #8ff3e3; }` with `.btn--primary:hover { background: var(--accent-hover); }`.

- [ ] **Step 3: Rename the variables everywhere**

```bash
perl -pi -e 's/--ink-2\b/--text-2/g; s/--teal-ink\b/--accent-ink/g; s/--ink\b/--text/g; s/--muted\b/--text-muted/g; s/--teal\b/--accent/g; s/--amber\b/--warn/g; s/--rose\b/--danger/g; s/--sky\b/--info/g; s/--lime\b/--chunk/g; s/--orange\b/--key/g' $(git ls-files 'src/**/*.astro' 'src/**/*.css')
grep -rnE -- '--(ink|teal|muted|amber|rose|sky|lime|orange)\b' src/ || echo "no old names left"
```

Expected: `no old names left`. (`tokens.css` is untracked so perl skips it; it already uses the new names.)

- [ ] **Step 4: Import the new files in `src/layouts/Base.astro`**

Replace `import '@/styles/global.css';` with:

```ts
import '@/styles/tokens.css';
import '@/styles/base.css';
```

(keep `import '@/styles/iso.css';` after them).

- [ ] **Step 5: Replace raw colours left in components**

`src/pages/index.astro`, in `.hero` `background`:

```css
    background:
      radial-gradient(ellipse 50% 60% at 75% 50%, color-mix(in srgb, var(--accent) 8%, transparent), transparent 70%),
      radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--grid-dot) 9%, transparent) 1px, transparent 0) 0 0 / 24px 24px;
```

`src/components/LessonPlayer.astro`:

- `.stage-card` `background`:

```css
    background:
      radial-gradient(ellipse 70% 60% at 50% 55%, color-mix(in srgb, var(--accent) 7%, transparent), transparent 70%),
      radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--grid-dot) 12%, transparent) 1px, transparent 0) 0 0 / 22px 22px,
      var(--bg-raise);
```

- `@keyframes row-flash` `from { background: color-mix(in srgb, var(--accent) 14%, transparent); }`
- frozen pill: `color: var(--frozen); border-color: color-mix(in srgb, var(--frozen) 45%, transparent);`
- warning pill `background: color-mix(in srgb, var(--warn) 10%, transparent);`
- `.sql` `background: var(--code-bg);`
- `.tok-str { color: var(--tok-str); }`, `.tok-com { color: var(--tok-com); }`

`src/layouts/Base.astro`: leave `<meta name="theme-color" content="#090e18" />` (a meta attribute cannot read CSS variables; Phase 2 adds one per scheme). The brand mark fills are handled in Task 9.

- [ ] **Step 6: Check no raw colour is left outside iso.css and tokens.css**

```bash
grep -rnE '#[0-9a-fA-F]{3,8}\b|rgba?\(' src/components src/pages src/layouts src/styles/base.css | grep -v 'theme-color' | grep -v 'M16 3\|M3 10.5\|M29 10.5' || echo clean
```

Expected: `clean`. (The command skips the `theme-color` meta and the three brand-mark `fill="#…"` paths in `Base.astro`; Task 9 turns those fills into variables.)

- [ ] **Step 7: Verify**

```bash
npm run check
npm test
npx playwright test
```

Expected: 0 errors, unit tests pass, the Playwright suite passes (screenshots and styles).

- [ ] **Step 8: Commit**

```bash
npm run format
git add -A src/styles src/components src/pages src/layouts
git commit -m "Split global.css into tokens.css and base.css with semantic variable names"
```

---

### Task 9: Stage colours as variables

Rewrite `src/styles/iso.css` so each kind's shades are defined once as `--kind-<kind>-top|left|right|on`, shared by blocks and legend swatches. Values are today's.

**Files:**
- Modify: `src/styles/iso.css` (whole file), `src/layouts/Base.astro` (brand mark)

- [ ] **Step 1: Replace `src/styles/iso.css` with**

```css
/*
 * Isometric stage. Every colour on the stage is a variable here so Phase 2 can add a light theme by
 * overriding them. Each block kind has three shades (top = lit, left, right = shade) and an ink for
 * flat labels printed on its top face (`on`). Blocks and legend swatches read the same variables.
 */

:root {
  --stage-slab-top: #101a2e;
  --stage-slab-edge: #22314d;
  --stage-slab-left: #0b1322;
  --stage-slab-right: #070d18;
  --stage-tile: #94a3b8;
  --stage-slot: #5d6b83;
  --stage-floor-label: #6b7a93;
  --stage-block-edge: rgba(6, 10, 18, 0.55);

  --kind-live-top: #5eead4;
  --kind-live-left: #14b8a6;
  --kind-live-right: #0d6e66;
  --kind-live-on: #042f2a;
  --kind-new-top: #fcd34d;
  --kind-new-left: #f59e0b;
  --kind-new-right: #a8590b;
  --kind-new-on: #422006;
  --kind-dead-top: #3a4660;
  --kind-dead-left: #2a3349;
  --kind-dead-right: #1b2234;
  --kind-dead-on: #fda4af;
  --kind-redirect-top: #7dd3fc;
  --kind-redirect-left: #38bdf8;
  --kind-redirect-right: #0369a1;
  --kind-redirect-on: #082f49;
  --kind-frozen-top: #f8fafc;
  --kind-frozen-left: #bfdbfe;
  --kind-frozen-right: #60a5fa;
  --kind-frozen-on: #1e3a8a;
  --kind-pointer-top: #cbd5e1;
  --kind-pointer-left: #94a3b8;
  --kind-pointer-right: #64748b;
  --kind-pointer-on: #0f172a;
  --kind-header-top: #64748b;
  --kind-header-left: #475569;
  --kind-header-right: #334155;
  --kind-header-on: #f1f5f9;
  --kind-chunk-top: #bef264;
  --kind-chunk-left: #84cc16;
  --kind-chunk-right: #4d7c0f;
  --kind-chunk-on: #1a2e05;
  --kind-future-top: #3d3115;
  --kind-future-left: #2e2410;
  --kind-future-right: #211a0b;
  --kind-future-on: var(--warn);
  --kind-txn-top: #bae6fd;
  --kind-txn-left: #38bdf8;
  --kind-txn-right: #0b5c8c;
  --kind-txn-on: #082f49;
  --kind-snapshot-top: #e2e8f0;
  --kind-snapshot-left: #94a3b8;
  --kind-snapshot-right: #475569;
  --kind-snapshot-on: #042f2a;
  --kind-key-top: #fdba74;
  --kind-key-left: #f97316;
  --kind-key-right: #9a3412;
  --kind-key-on: #431407;
  --kind-neutral-top: #64748b;
  --kind-neutral-left: #475569;
  --kind-neutral-right: #334155;
  --kind-neutral-on: #042f2a;
}

.iso { width: 100%; height: auto; overflow: visible; }

.iso-slab-top { fill: var(--stage-slab-top); stroke: var(--stage-slab-edge); stroke-width: 1; }
.iso-slab-left { fill: var(--stage-slab-left); }
.iso-slab-right { fill: var(--stage-slab-right); }

.iso-tile {
  fill: color-mix(in srgb, var(--stage-tile) 3.5%, transparent);
  stroke: color-mix(in srgb, var(--stage-tile) 16%, transparent);
  stroke-width: 1;
  stroke-dasharray: 3 4;
}
.iso-slot { font: 500 10px var(--font-mono); fill: var(--stage-slot); }
.iso-floor-label { font: 500 10px var(--font-mono); fill: var(--stage-floor-label); letter-spacing: 0.08em; text-transform: uppercase; }

/* Kind → shades. Default (and live, expiring) is teal. */
.iso-block,
.swatch {
  --top: var(--kind-live-top);
  --left: var(--kind-live-left);
  --right: var(--kind-live-right);
  --on-top: var(--kind-live-on);
}
:is(.iso-block, .swatch)[data-kind='new'] { --top: var(--kind-new-top); --left: var(--kind-new-left); --right: var(--kind-new-right); --on-top: var(--kind-new-on); }
:is(.iso-block, .swatch)[data-kind='dead'] { --top: var(--kind-dead-top); --left: var(--kind-dead-left); --right: var(--kind-dead-right); --on-top: var(--kind-dead-on); }
:is(.iso-block, .swatch)[data-kind='redirect'] { --top: var(--kind-redirect-top); --left: var(--kind-redirect-left); --right: var(--kind-redirect-right); --on-top: var(--kind-redirect-on); }
:is(.iso-block, .swatch)[data-kind='frozen'] { --top: var(--kind-frozen-top); --left: var(--kind-frozen-left); --right: var(--kind-frozen-right); --on-top: var(--kind-frozen-on); }
:is(.iso-block, .swatch)[data-kind='pointer'] { --top: var(--kind-pointer-top); --left: var(--kind-pointer-left); --right: var(--kind-pointer-right); --on-top: var(--kind-pointer-on); }
:is(.iso-block, .swatch)[data-kind='header'] { --top: var(--kind-header-top); --left: var(--kind-header-left); --right: var(--kind-header-right); --on-top: var(--kind-header-on); }
:is(.iso-block, .swatch)[data-kind='chunk'] { --top: var(--kind-chunk-top); --left: var(--kind-chunk-left); --right: var(--kind-chunk-right); --on-top: var(--kind-chunk-on); }
:is(.iso-block, .swatch)[data-kind='future'] { --top: var(--kind-future-top); --left: var(--kind-future-left); --right: var(--kind-future-right); --on-top: var(--kind-future-on); }
:is(.iso-block, .swatch)[data-kind='txn'] { --top: var(--kind-txn-top); --left: var(--kind-txn-left); --right: var(--kind-txn-right); --on-top: var(--kind-txn-on); }
:is(.iso-block, .swatch)[data-kind='snapshot'] { --top: var(--kind-snapshot-top); --left: var(--kind-snapshot-left); --right: var(--kind-snapshot-right); --on-top: var(--kind-snapshot-on); }
:is(.iso-block, .swatch)[data-kind='key'] { --top: var(--kind-key-top); --left: var(--kind-key-left); --right: var(--kind-key-right); --on-top: var(--kind-key-on); }
:is(.iso-block, .swatch)[data-kind='neutral'] { --top: var(--kind-neutral-top); --left: var(--kind-neutral-left); --right: var(--kind-neutral-right); --on-top: var(--kind-neutral-on); }

.iso-block {
  --edge: var(--stage-block-edge);
  --label: var(--text);
}
.iso-block[data-kind='dead'] { --label: var(--danger); }
.iso-block[data-kind='redirect'],
.iso-block[data-kind='txn'] { --label: var(--info); }

.iso-face {
  stroke: var(--edge);
  stroke-width: 1;
  stroke-linejoin: round;
  transition: fill 480ms var(--ease-out), stroke 480ms var(--ease-out), opacity 480ms var(--ease-out);
}
.iso-face--top { fill: var(--top); }
.iso-face--left { fill: var(--left); }
.iso-face--right { fill: var(--right); }
.iso-body { transform-box: fill-box; }

/* Kinds marked by an outline on the top face */
.iso-block[data-kind='expiring'] .iso-face--top { stroke: var(--warn); stroke-width: 2; stroke-dasharray: 5 4; }
.iso-block[data-kind='dead'] .iso-face--top { stroke: var(--danger); stroke-width: 1.5; stroke-dasharray: 4 4; }
.iso-block[data-kind='future'] .iso-face--top { stroke: color-mix(in srgb, var(--warn) 45%, transparent); stroke-dasharray: 3 3; }

.iso-label {
  font: 600 12px var(--font-mono);
  fill: var(--label);
  paint-order: stroke;
  stroke: var(--bg);
  stroke-width: 4px;
  stroke-linejoin: round;
  pointer-events: none;
}

/* Flat label printed on a top face: dark ink on the lit colour. Size is set inline by stage.ts to fit. */
.iso-label--flat {
  font: 700 14px var(--font-mono);
  fill: var(--on-top);
  stroke: none;
}
.iso-label:not(.iso-label--flat) { dominant-baseline: auto; }

/* Focus ring: a pulsing outline just outside the top face. */
.iso-ring { fill: none; stroke: var(--top); stroke-width: 1.5; opacity: 0; }
.iso-block.is-focus .iso-ring { animation: iso-ring 2.6s var(--ease-out) infinite; }
@keyframes iso-ring {
  0% { opacity: 0.95; stroke-width: 2.5; }
  70%, 100% { opacity: 0.15; stroke-width: 1; }
}

/* Links between blocks */
.iso-link { fill: none; stroke-width: 2; stroke-linecap: round; }
.iso-link--ctid { stroke: var(--warn); }
.iso-link--points { stroke: var(--info); }
.iso-link--sees {
  stroke: var(--info);
  stroke-dasharray: 2 7;
  animation: iso-flow 1.1s linear infinite;
}
@keyframes iso-flow { to { stroke-dashoffset: -18; } }
.iso-arrowhead--ctid { fill: var(--warn); }
.iso-arrowhead--sees,
.iso-arrowhead--points { fill: var(--info); }

@media (prefers-reduced-motion: reduce) {
  .iso-block.is-focus .iso-ring { animation: none; opacity: 0.8; stroke-width: 2; }
  .iso-link--sees { animation: none; }
}

/* Legend swatch: a tiny cube drawn with CSS so it matches the stage. */
.swatch {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 2px;
  background: linear-gradient(180deg, var(--top) 0 55%, var(--right) 55% 100%);
  flex: none;
}
.swatch[data-kind='expiring'] { outline: 1.5px dashed var(--warn); outline-offset: 1px; }
.swatch[data-kind='dead'] { outline: 1.5px dashed var(--danger); outline-offset: 1px; }
.swatch[data-kind='future'] { outline: 1.5px dashed color-mix(in srgb, var(--warn) 60%, transparent); outline-offset: 1px; height: 6px; }
.swatch[data-kind='redirect'],
.swatch[data-kind='pointer'] { height: 6px; }
```

Notes for the reviewer: the old `snapshot` and `neutral` kinds had no `--on-top`, so they used the fallback `#042f2a`; `--kind-snapshot-on` / `--kind-neutral-on` keep that. The old `future` swatch outline was `rgba(251, 191, 36, 0.6)` = `--warn` at 60%.

- [ ] **Step 2: Use the variables for the brand mark in `src/layouts/Base.astro`**

```html
<path d="M16 3 29 10.5 16 18 3 10.5Z" fill="var(--kind-live-top)"></path>
<path d="M3 10.5 16 18v11L3 21.5Z" fill="var(--kind-live-left)"></path>
<path d="M29 10.5 16 18v11l13-7.5Z" fill="var(--kind-live-right)"></path>
```

- [ ] **Step 3: Verify**

```bash
npm run check
npx playwright test
```

Expected: 0 errors; the Playwright suite passes (screenshots and styles). Then at http://localhost:4321 open `vacuum-cleans-up`, `toast`, `xid-wraparound` and `gist-exclusion` and step through: every kind keeps its colour, legend swatches match the blocks.

- [ ] **Step 4: Commit**

```bash
npm run format
git add src/styles/iso.css src/layouts/Base.astro
git commit -m "Define stage colours once as --kind-* variables shared by blocks and swatches"
```

---

### Task 10: Self-host the fonts

**Files:**
- Modify: `astro.config.mjs`, `src/layouts/Base.astro`, `src/styles/tokens.css`

- [ ] **Step 1: Configure fonts in `astro.config.mjs`**

```js
// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  site: 'https://postgres-guru.example',
  output: 'static',
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: 'IBM Plex Sans',
      cssVariable: '--font-sans',
      weights: [400, 500, 600],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-sans-serif', 'system-ui', 'sans-serif'],
    },
    {
      provider: fontProviders.fontsource(),
      name: 'JetBrains Mono',
      cssVariable: '--font-mono',
      weights: [400, 500, 600],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-monospace', 'monospace'],
    },
  ],
});
```

(The same weights Google serves today. Flat stage labels ask for 700, which the browser synthesises from 600; loading a real 700 would change how they look, so that decision belongs to Phase 2. The fontsource provider downloads the files at build time and serves them from the site itself.)

- [ ] **Step 2: Replace the Google Fonts links in `src/layouts/Base.astro`**

Add to the frontmatter: `import { Font } from 'astro:assets';`

Delete the two `<link rel="preconnect" …>` lines and the Google Fonts stylesheet `<link>`, and put in their place:

```astro
<Font cssVariable="--font-sans" preload />
<Font cssVariable="--font-mono" />
```

- [ ] **Step 3: Remove the temporary font variables from `src/styles/tokens.css`**

Delete the `--font-sans: …` and `--font-mono: …` lines added in Task 8 Step 1.

- [ ] **Step 4: Verify**

```bash
npm run check
npm run build
grep -c "fonts.googleapis" dist/index.html || true
npx playwright test
```

Expected: 0 errors; build succeeds; `0` Google references; screenshots pass. If only text anti-aliasing differs (Fontsource and Google can ship different builds of the same font), open the diff images in test-results/ and confirm glyph shapes, sizes and positions are the same. Then re-record with `--update-snapshots` and say so in the commit message. Never re-record for a colour or layout difference. The style JSON (`*-styles.json`) may be re-recorded here for font-family and font-metric (box size) changes only; open the diff and confirm every other property is unchanged. In the browser's network panel on http://localhost:4321 the font files come from the site itself.

- [ ] **Step 5: Commit**

```bash
npm run format
git add astro.config.mjs src/layouts/Base.astro src/styles/tokens.css
git commit -m "Serve IBM Plex Sans and JetBrains Mono from the site via Astro fonts"
```

---

### Task 11: Move shared components into folders; add PlayButton

**Files:**
- Move: `src/components/Icon.astro → src/components/ui/Icon.astro`, `HeroStage.astro → home/HeroStage.astro`, `hero-scene.ts → home/hero-scene.ts`, `LessonPlayer.astro → lesson/LessonPlayer.astro`
- Create: `src/components/ui/PlayButton.astro`
- Modify: imports in `src/pages/index.astro`, `src/pages/lessons/index.astro`, `src/pages/lessons/[slug].astro`, the moved files

- [ ] **Step 1: Move**

```bash
mkdir -p src/components/{ui,home,lesson,layout,course}
git mv src/components/Icon.astro src/components/ui/Icon.astro
git mv src/components/HeroStage.astro src/components/home/HeroStage.astro
git mv src/components/hero-scene.ts src/components/home/hero-scene.ts
git mv src/components/LessonPlayer.astro src/components/lesson/LessonPlayer.astro
```

- [ ] **Step 2: Fix imports**

```bash
perl -pi -e "s#'\@/components/Icon.astro'#'\@/components/ui/Icon.astro'#; s#'\@/components/HeroStage.astro'#'\@/components/home/HeroStage.astro'#; s#'\@/components/hero-scene'#'\@/components/home/hero-scene'#; s#'\@/components/LessonPlayer.astro'#'\@/components/lesson/LessonPlayer.astro'#" src/pages/index.astro src/pages/lessons/index.astro 'src/pages/lessons/[slug].astro'
perl -pi -e "s#from './Icon.astro'#from '\@/components/ui/Icon.astro'#" src/components/home/HeroStage.astro src/components/lesson/LessonPlayer.astro
```

- [ ] **Step 3: Write `src/components/ui/PlayButton.astro`**

```astro
---
/**
 * Play / pause toggle for a [data-player]. player.ts flips aria-pressed and the aria-label;
 * base.css shows the icon that matches aria-pressed.
 */
import Icon from './Icon.astro';
---

<button class="icon-btn play-btn" type="button" data-play aria-pressed="false" aria-label="Play walkthrough">
  <Icon name="play" class="play-btn__play" />
  <Icon name="pause" class="play-btn__pause" />
</button>
```

- [ ] **Step 4: Use it**

In `src/components/home/HeroStage.astro` and `src/components/lesson/LessonPlayer.astro`, replace the `<button class="icon-btn play-btn" …> … </button>` block (button with the two `Icon`s) with `<PlayButton />` and add `import PlayButton from '@/components/ui/PlayButton.astro';` to the frontmatter. In `HeroStage.astro` remove the now-unused `Icon` import.

- [ ] **Step 5: Verify**

```bash
npm run check
npx playwright test
```

Expected: 0 errors, 0 unused-import hints; the Playwright suite passes (screenshots and styles).

- [ ] **Step 6: Commit**

```bash
npm run format
git add -A src/components src/pages
git commit -m "Group components into ui, home and lesson folders; share the play button"
```

---

### Task 12: Site header and footer components

**Files:**
- Create: `src/components/layout/SiteHeader.astro`, `src/components/layout/SiteFooter.astro`
- Modify: `src/layouts/Base.astro`

- [ ] **Step 1: Write `src/components/layout/SiteHeader.astro`**

Frontmatter:

```astro
---
import { lessons } from '@/lessons';

const onLessons = Astro.url.pathname.replace(/\/$/, '') === '/lessons';
const first = lessons[0];
---
```

Template: move the whole `<header class="site-header"> … </header>` element from `Base.astro` here unchanged (it uses `onLessons` and `first`). Styles: move from `Base.astro`'s `<style>` every rule from `.site-header {` through the `@media (max-width: 520px) { .site-nav > .link { display: none; } }` block into a `<style>` block here.

- [ ] **Step 2: Write `src/components/layout/SiteFooter.astro`**

No frontmatter. Template: move the `<footer class="site-footer"> … </footer>` element from `Base.astro`. Styles: move the `.site-footer`, `.site-footer__inner`, `.site-footer__links`, `.site-footer__links .link` rules.

- [ ] **Step 3: Slim `src/layouts/Base.astro`**

Frontmatter becomes:

```astro
---
import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/iso.css';
import { Font } from 'astro:assets';
import SiteFooter from '@/components/layout/SiteFooter.astro';
import SiteHeader from '@/components/layout/SiteHeader.astro';
import { lessons } from '@/lessons';

interface Props {
  title: string;
  description: string;
}
const { title, description } = Astro.props;
const fullTitle = title === 'Postgres Guru' ? title : `${title} · Postgres Guru`;
// Reading order for the "Continue lesson N" buttons (lib/continue.ts).
const order = lessons.map((l, i) => ({ slug: l.slug, n: i + 1 }));
---
```

Body becomes:

```astro
  <body>
    <a class="skip-link" href="#main">Skip to content</a>
    <SiteHeader />
    <script type="application/json" id="lesson-order" set:html={JSON.stringify(order)} />
    <main id="main">
      <slot />
    </main>
    <SiteFooter />
  </body>
```

The `<head>` stays as left by Task 10. The `<script>` from Task 5 stays. The `<style>` block is now empty: delete it.

- [ ] **Step 4: Verify**

```bash
npm run check
npx playwright test
```

Expected: 0 errors; the Playwright suite passes (screenshots and styles). At 375 wide the "Lessons" and "How it works" links are still hidden and the Continue button still shows.

- [ ] **Step 5: Commit**

```bash
npm run format
git add src/components/layout src/layouts/Base.astro
git commit -m "Move the site header and footer into layout components"
```

---

### Task 13: Split the lesson player and lesson page into components

**Files:**
- Create: `src/components/lesson/Inspector.astro`, `SqlBlock.astro`, `StepList.astro`, `LessonHeader.astro`, `LessonEnd.astro`
- Modify: `src/components/lesson/LessonPlayer.astro`, `src/pages/lessons/[slug].astro`

The `data-*` hooks that `src/lib/iso/player.ts` reads (`data-rows`, `data-step-sql`, `data-step-sql-wrap`, `data-goto`) must stay on the same elements.

- [ ] **Step 1: Write `src/components/lesson/Inspector.astro`**

```astro
---
/** The table under the stage: the step's state as rows. player.ts re-renders <tbody data-rows> on every step. */
import { STATE_LABEL } from '@/lib/iso/labels';
import type { InspectorRow, Scene } from '@/lib/iso/types';

interface Props {
  inspector: NonNullable<Scene['inspector']>;
  rows: InspectorRow[];
}
const { inspector, rows } = Astro.props;
---

<div class="inspector">
  <div class="inspector__head">
    <h3>{inspector.title}</h3>
    {inspector.hint && <span class="inspector__hint" set:html={inspector.hint} />}
  </div>
  <div class="inspector__scroll" tabindex="0" role="region" aria-label={inspector.title}>
    <table>
      <thead>
        <tr>
          {inspector.columns.map((c) => <th scope="col">{c}</th>)}
          <th scope="col">state</th>
        </tr>
      </thead>
      <tbody data-rows>
        {rows.map((r) => (
          <tr data-state={r.state}>
            {r.cells.map((c) => <td>{c}</td>)}
            <td><span class="state-pill">{r.label ?? STATE_LABEL[r.state]}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
</div>
```

Style: move from `LessonPlayer.astro` into a `<style>` here every rule from `.inspector {` through `:global(.inspector tr[data-state='warning'] td) { … }` (the inspector box, head, hint, scroll, `table`, `th`, `.inspector td`, row states, `row-flash`, `.state-pill` and its state colours). Add at the end:

```css
  @media (max-width: 520px) {
    th, :global(.inspector td) { padding-inline: 12px; }
  }
```

- [ ] **Step 2: Write `src/components/lesson/SqlBlock.astro`**

```astro
---
/** The step's SQL. player.ts swaps the <code data-step-sql> contents and hides the wrapper when a step has none. */
import { highlightSql } from '@/lib/sql';

interface Props {
  sql?: string;
}
const { sql } = Astro.props;
---

<div class="sql" data-step-sql-wrap hidden={!sql}>
  <div class="sql__bar"><span>psql</span></div>
  <pre><code data-step-sql set:html={sql ? highlightSql(sql) : ''} /></pre>
</div>
```

Style: move the `.sql`, `.sql[hidden]`, `.sql__bar`, `.sql pre`, `.sql code` and `:global(.tok-*)` rules from `LessonPlayer.astro`.

- [ ] **Step 3: Write `src/components/lesson/StepList.astro`**

```astro
---
/** Every step as a button. player.ts moves .is-current / .is-done and aria-current as the reader steps. */
import type { Step } from '@/lib/iso/types';

interface Props {
  steps: Step[];
}
const { steps } = Astro.props;
---

<ol class="steps" aria-label="All steps">
  {steps.map((s, i) => (
    <li>
      <button type="button" class:list={['steps__btn', { 'is-current': i === 0 }]} data-goto={i} aria-current={i === 0 ? 'step' : undefined}>
        <span class="steps__num">{String(i + 1).padStart(2, '0')}</span>
        <span>{s.title}</span>
      </button>
    </li>
  ))}
</ol>
```

Style: move the `.steps`, `.steps__btn` (all states), `.steps__num` rules from `LessonPlayer.astro`.

- [ ] **Step 4: Slim `src/components/lesson/LessonPlayer.astro`**

Frontmatter:

```astro
---
import PlayButton from '@/components/ui/PlayButton.astro';
import Icon from '@/components/ui/Icon.astro';
import Inspector from './Inspector.astro';
import SqlBlock from './SqlBlock.astro';
import StepList from './StepList.astro';
import { legendFor } from '@/lib/iso/labels';
import { sceneJson, sceneViewBox } from '@/lib/iso/stage';
import type { Lesson } from '@/lessons/types';

interface Props {
  lesson: Lesson;
}
const { lesson } = Astro.props;
const { scene } = lesson;
const first = scene.steps[0];
const total = scene.steps.length;
const legend = legendFor(scene);
---
```

In the template: replace the `{inspector && ( <div class="inspector"> … </div> )}` block with `{scene.inspector && <Inspector inspector={scene.inspector} rows={first.rows ?? []} />}`; replace the `<div class="sql" …> … </div>` block with `<SqlBlock sql={first.sql} />`; replace the `<ol class="steps" …> … </ol>` block with `<StepList steps={scene.steps} />`. Everything else (stage card, legend, narrative, controls, kbd hint, the `mountAllPlayers` script) stays.

In the `<style>` block: delete the rules moved in Steps 1–3. In the `@media (max-width: 1023px)` block change `.inspector { order: 4; }` to `.player :global(.inspector) { order: 4; }` and `.steps { order: 5; }` to `.player :global(.steps) { order: 5; }`. In the `@media (max-width: 520px)` block delete the `th, :global(.inspector td)` line (moved to Inspector).

- [ ] **Step 5: Write `src/components/lesson/LessonHeader.astro`**

```astro
---
/** Crumbs, title, summary and the meta row. The "Completed" badge reads saved progress. */
import Icon from '@/components/ui/Icon.astro';
import type { Lesson, Module } from '@/lessons/types';

interface Props {
  lesson: Lesson;
  /** 1-based lesson number across the course. */
  n: number;
  mod?: Module;
}
const { lesson, n, mod } = Astro.props;
---
```

Template: move the `<header class="lesson-head"> … </header>` element from `[slug].astro`, replacing `{pos + 1}` with `{n}`. Script: move the `watchProgress` badge `<script>` from `[slug].astro`. Style: move `.lesson-head`, `.crumbs`, `.meta*` rules.

- [ ] **Step 6: Write `src/components/lesson/LessonEnd.astro`**

```astro
---
/** After the player: what to keep, sources, and the next lesson. */
import Icon from '@/components/ui/Icon.astro';
import type { Lesson } from '@/lessons/types';

interface Props {
  lesson: Lesson;
  nextUp?: Lesson;
}
const { lesson, nextUp } = Astro.props;
---
```

Template: move the `<section class="wrap takeaways" …>` and `<section class="wrap further" …>` elements from `[slug].astro`. Style: move `.takeaways*`, `.further*`, `.next*` rules and their `@media (max-width: 760px)` block.

- [ ] **Step 7: Slim `src/pages/lessons/[slug].astro`**

```astro
---
import Base from '@/layouts/Base.astro';
import LessonEnd from '@/components/lesson/LessonEnd.astro';
import LessonHeader from '@/components/lesson/LessonHeader.astro';
import LessonPlayer from '@/components/lesson/LessonPlayer.astro';
import { lessons } from '@/lessons';
import { moduleById } from '@/lessons/modules';
import type { Lesson } from '@/lessons/types';

export function getStaticPaths() {
  return lessons.map((lesson) => ({ params: { slug: lesson.slug }, props: { lesson } }));
}

interface Props {
  lesson: Lesson;
}
const { lesson } = Astro.props;
const pos = lessons.findIndex((l) => l.slug === lesson.slug);
---

<Base title={lesson.title} description={lesson.summary}>
  <LessonHeader lesson={lesson} n={pos + 1} mod={moduleById.get(lesson.module)} />
  <div class="wrap lesson-body">
    <LessonPlayer lesson={lesson} />
  </div>
  <LessonEnd lesson={lesson} nextUp={lessons[pos + 1]} />
</Base>

<style>
  .lesson-body { padding-bottom: 24px; }
</style>
```

- [ ] **Step 8: Verify**

```bash
npm run check
npm test
npx playwright test
```

Expected: 0 errors; unit tests pass; the Playwright suite passes (screenshots and styles). In the browser at 1440 and 375: step with the arrow keys and the step list; the inspector rows flash on change; the SQL block hides on a step without SQL (`xid-wraparound` has some); "Completed" appears after the last step.

- [ ] **Step 9: Commit**

```bash
npm run format
git add src/components/lesson 'src/pages/lessons/[slug].astro'
git commit -m "Split the lesson player and lesson page into focused components"
```

---

### Task 14: LessonRow component for the lessons page

**Files:**
- Create: `src/components/course/LessonRow.astro`
- Modify: `src/pages/lessons/index.astro`

- [ ] **Step 1: Write `src/components/course/LessonRow.astro`**

```astro
---
/** One lesson in a course list. The lessons page script fills in status from saved progress (data-progress-*). */
import Icon from '@/components/ui/Icon.astro';
import type { Lesson } from '@/lessons/types';

interface Props {
  lesson: Lesson;
  /** 1-based lesson number across the course. */
  n: number;
}
const { lesson: l, n } = Astro.props;
---

<li>
  <a class="lessons__item" href={`/lessons/${l.slug}/`} data-progress-item={l.slug}>
    <span class="lessons__num">
      <span class="lessons__n">{String(n).padStart(2, '0')}</span>
      <Icon name="check" class="lessons__check" />
    </span>
    <span class="lessons__text">
      <span class="lessons__title">{l.title}</span>
      <span class="lessons__summary">{l.summary}</span>
    </span>
    <span class="lessons__min" data-progress-label data-default={`${l.minutes} min`}>{l.minutes} min</span>
  </a>
</li>
```

Style: move from `src/pages/lessons/index.astro` the rules `.lessons__item` (and `:hover`), `.lessons__num, .lessons__min`, `.lessons__text`, `.lessons__title`, `.lessons__summary`, `.lessons__num { position: relative; }`, `.lessons__item :global(.lessons__check)`, and the four `.lessons__item[data-status=…]` rules. Move `.lessons__list li:first-child .lessons__item { padding-top: 0; }` too, rewritten as `li:first-child .lessons__item { padding-top: 0; }`.

- [ ] **Step 2: Use it in `src/pages/lessons/index.astro`**

Replace the `{g.items.map(({ l, n }) => ( <li> … </li> ))}` block with `{g.items.map(({ l, n }) => <LessonRow lesson={l} n={n} />)}`, add `import LessonRow from '@/components/course/LessonRow.astro';`, and remove the now-unused `Icon` import.

- [ ] **Step 3: Verify**

```bash
npm run check
npx playwright test
```

Expected: 0 errors; the Playwright suite passes (screenshots and styles). In the browser with some saved progress: done lessons show a check, started ones "Step N of M" in amber, module counts update; "Reset progress" still asks first.

- [ ] **Step 4: Commit**

```bash
npm run format
git add src/components/course src/pages/lessons/index.astro
git commit -m "Extract LessonRow for course lists"
```

---

### Task 15: Sitemap, canonical links, 404 page

**Files:**
- Create: `src/pages/404.astro`
- Modify: `astro.config.mjs`, `src/layouts/Base.astro`, `package.json`

- [ ] **Step 1: Install the sitemap integration**

```bash
npm install @astrojs/sitemap@^3
```

In `astro.config.mjs` add `import sitemap from '@astrojs/sitemap';` and `integrations: [sitemap()],` to the config object.

- [ ] **Step 2: Canonical link in `src/layouts/Base.astro`**

Frontmatter: `const canonical = new URL(Astro.url.pathname, Astro.site);`
Head, after the description meta: `<link rel="canonical" href={canonical} />` and `<link rel="sitemap" href="/sitemap-index.xml" />`.

- [ ] **Step 3: Write `src/pages/404.astro`**

```astro
---
import Base from '@/layouts/Base.astro';
import Icon from '@/components/ui/Icon.astro';
---

<Base title="Page not found" description="This page does not exist. Every Postgres Guru lesson is listed on the lessons page.">
  <section class="wrap notfound">
    <p class="kicker">404</p>
    <h1>This page is not here</h1>
    <p class="lede">The address may be old or mistyped. Every lesson is listed on the lessons page.</p>
    <p><a class="btn btn--primary" href="/lessons/">All lessons <Icon name="arrow-right" /></a></p>
  </section>
</Base>

<style>
  .notfound {
    display: grid;
    gap: 18px;
    justify-items: start;
    padding-block: 96px 48px;
  }
  .notfound h1 { font-size: var(--step-3); }
</style>
```

(The spec's search button on the 404 page arrives with search in Phase 3.)

- [ ] **Step 4: Verify**

```bash
npm run check
npm run build
ls dist/sitemap-index.xml dist/404.html
grep -o '<link rel="canonical"[^>]*>' dist/lessons/wal/index.html
npx playwright test
```

Expected: both files exist; canonical is `https://postgres-guru.example/lessons/wal/`; the Playwright suite passes (screenshots and styles). Open http://localhost:4321/nope at 1440 and 375: the 404 page shows with header and footer, no horizontal scroll.

- [ ] **Step 5: Commit**

```bash
npm run format
git add astro.config.mjs package.json package-lock.json src/layouts/Base.astro src/pages/404.astro
git commit -m "Add a sitemap, canonical links and a 404 page"
```

---

### Task 16: Accessibility and keyboard tests

**Files:**
- Create: `tests/e2e/a11y.spec.ts`

- [ ] **Step 1: Write the test**

```ts
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const pages = ['/', '/lessons/', '/lessons/update-writes-new-row/', '/no-such-page/'];

for (const path of pages) {
  test(`no serious accessibility problems: ${path}`, async ({ page }) => {
    await page.goto(path);
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(serious).toEqual([]);
  });
}

test('an unknown address answers 404', async ({ page }) => {
  const response = await page.goto('/no-such-page/');
  expect(response?.status()).toBe(404);
});

test('arrow keys step through a lesson and update the address', async ({ page }) => {
  await page.goto('/lessons/update-writes-new-row/');
  const index = page.locator('[data-step-index]').first();
  await expect(index).toHaveText('Step 1 of 8');
  await page.keyboard.press('ArrowRight');
  await expect(index).toHaveText('Step 2 of 8');
  await expect(page).toHaveURL(/#step-2$/);
  await page.keyboard.press('ArrowLeft');
  await expect(index).toHaveText('Step 1 of 8');
});

test('the play control has a name and a pressed state', async ({ page }) => {
  await page.goto('/lessons/update-writes-new-row/');
  const play = page.locator('.player [data-play]');
  await expect(play).toHaveAttribute('aria-label', 'Play walkthrough');
  await expect(play).toHaveAttribute('aria-pressed', 'false');
});
```

- [ ] **Step 2: Run**

Run: `npx playwright test tests/e2e/a11y.spec.ts`
Expected: 14 passed (7 tests × desktop and mobile). If axe reports a violation, the message names the rule and the element: fix it in that element's component (for example a missing accessible name or a contrast pair), re-run, and re-run `tests/e2e/visual.spec.ts`. If the fix changes pixels on purpose, list it in the commit message and refresh only that screenshot with `--update-snapshots -g "<page name>"`.

- [ ] **Step 3: Commit**

```bash
npm run format
git add tests/e2e/a11y.spec.ts
git commit -m "Add axe accessibility checks and keyboard tests"
```

---

### Task 17: One verify command, docs, final check

**Files:**
- Modify: `package.json`, `CLAUDE.md`, `.claude/skills/new-lesson/SKILL.md`

- [ ] **Step 1: Add `verify`**

In `package.json` `scripts`:

```json
"verify": "astro check && prettier --check . && vitest run && playwright test"
```

(`playwright test` builds the site through its `webServer` command.)

- [ ] **Step 2: Update `CLAUDE.md`**

- Stack: replace the "No CSS framework" line with: "No CSS framework: semantic tokens in `src/styles/tokens.css`, base styles in `src/styles/base.css`, stage colours as `--kind-*` / `--stage-*` variables in `src/styles/iso.css`. Fonts are self-hosted through Astro's fonts API (`astro.config.mjs`)."
- Commands: add

```bash
npm test         # unit tests (vitest), including the lesson-data checker
npm run test:e2e # screenshots, accessibility and keyboard tests (playwright, builds the site)
npm run format   # prettier (lesson data in src/lessons/ is excluded)
npm run verify   # all of the above plus astro check — run before calling work done
```

- Layout: replace the `components/` line with

```
  components/
    layout/             SiteHeader, SiteFooter
    ui/                 Icon, PlayButton
    home/               HeroStage + hero-scene.ts (looping home visual)
    lesson/             LessonPlayer (stage, narrative, controls) + Inspector, SqlBlock, StepList, LessonHeader, LessonEnd
    course/             LessonRow
  lib/continue.ts       "Continue lesson N" choice for header and hero buttons
tests/unit/             vitest: sql, progress, continue, stage labels, lesson-data rules
tests/e2e/              playwright: screenshot baseline, axe, keyboard
```

- How the stage works: replace "keep it ≤ 4 chars" with "the stage shrinks a flat label to fit its top face; `npm test` fails if any label would drop below 10px (about 4 characters on a default block)". Replace the sentence about a new kind with: "A new kind needs the `BlockKind` union, four `--kind-<kind>-top|left|right|on` variables and one `:is(.iso-block, .swatch)[data-kind=…]` rule in `iso.css`, and a word in `KIND_LABEL`."
- Design rules: replace "Use the tokens in `global.css`" with "Use the tokens in `tokens.css`".
- Writing lessons: add "`npm test` checks the step count, unique block ids, links, inspector cell counts, label fit, and that `docs/curriculum.md`'s live rows match the registry."

- [ ] **Step 3: Update `.claude/skills/new-lesson/SKILL.md`**

```bash
grep -n "components/\|global.css\|4 chars\|≤ 4\|npm run check" .claude/skills/new-lesson/SKILL.md
```

For each hit: point component paths at the new folders, `global.css` at `tokens.css`, the label rule at the label-fit rule above, and add `npm test` next to `npm run check` in its finishing steps.

- [ ] **Step 4: Full verification**

```bash
npm run verify
```

Expected: `astro check` 0 errors; Prettier clean; all unit tests pass; Playwright: the visual and style baselines + 14 a11y/keyboard tests pass.

Then in the in-app browser at 1440 and 375 wide, on http://localhost:4321: home (hero loop paused under reduced motion, play button works), lessons page (progress marks, reset), `update-writes-new-row` (step, play, inspector), `gist-exclusion` (labels fit), `toast` (two floors), `/nope` (404). No horizontal page scroll at 375.

- [ ] **Step 5: Commit**

```bash
npm run format
git add package.json CLAUDE.md .claude/skills/new-lesson/SKILL.md
git commit -m "Add npm run verify and document the new structure"
```

---

## After Phase 1

Write `docs/superpowers/plans/…-redesign-phase-2-visual-system.md` (themes, palette, light stage, spacing scale) from the spec's Phase 2 section, then Phase 3 (header, search dialog, home, lessons page, lesson page with course drawer, mobile controls). Each refreshes the screenshot baseline deliberately with `--update-snapshots` once its pages are reviewed.
