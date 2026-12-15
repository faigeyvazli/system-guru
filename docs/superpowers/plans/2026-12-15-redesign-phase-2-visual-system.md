# Redesign Phase 2: Visual system — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a light theme next to the dark default (following the OS, with a header toggle that is remembered), move both themes to the palettes approved on 2026-12-15, give every stage colour a light variant, and put spacing on a 4/8 scale.

**Architecture:** Every colour token is written once as `light-dark(<light>, <dark>)`. `:root` declares `color-scheme: light dark`, so with no saved choice the OS decides, even without JavaScript. A saved choice sets `html[data-theme]`, which pins `color-scheme`. A tiny inline script in `<head>` applies the saved choice before first paint. A unit test enforces the palette rules (text contrast, border contrast, label ink, kind distinctness per lesson), reading the values straight from the CSS. Playwright gains light projects next to the dark ones.

**Tech Stack:** Astro 7.5, TypeScript strict, CSS `light-dark()` (Chrome 123+, Safari 17.5+, Firefox 120+), Vitest, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, Phase 2 section. The palette values below were approved by the user on 2026-12-15 and checked by script before this plan was written.

**Ground rules for every task**

- Work on a new branch `redesign-phase-2` from `main`. Commit at the end of each task, and run `npm run format` first.
- `npm run verify` (astro check, Prettier, Vitest, Playwright) must pass at the end of every task.
- Phase 2 changes the look on purpose, so snapshots are re-recorded in Tasks 3, 4, 5 and 6.
  - Before re-recording, open the diff images in `test-results/` and confirm that every change is one this task intends.
  - Then run `npx playwright test --update-snapshots` and name what changed in the commit message.
  - Never re-record a diff you cannot explain.
- Tasks 1 and 2 must not change any snapshot.
- Leave the dev server on 4321 alone; Playwright serves on 4322.
- End commit messages with the repo's Co-Authored-By line.

---

## File map

```
src/lib/theme.ts                       new: theme key, colours, boot script, setTheme
src/components/ui/ThemeToggle.astro    new: header toggle
src/components/ui/Icon.astro           + sun, moon
src/components/layout/SiteHeader.astro + ThemeToggle
src/layouts/Base.astro                 + boot script, theme-color metas per scheme
src/styles/tokens.css                  light-dark() tokens, new palettes, spacing scale; channel tokens removed
src/styles/iso.css                     light-dark() stage colours, new kind values
src/components/**, src/pages/**        alpha colours via color-mix; spacing via tokens
tests/unit/theme.test.ts               new
tests/unit/palette.test.ts             new: contrast and distinctness rules, read from the CSS
tests/unit/color.ts                    new: hex parsing, WCAG contrast, ΔE (CIE76)
tests/e2e/theme.spec.ts                new: toggle, persistence, no flash, meta colour
playwright.config.ts                   explicit colorScheme; desktop-light and mobile-light projects
CLAUDE.md, README.md                   themes, palette rules, spacing scale
```

---

### Task 1: Theme plumbing (no visible change)

**Files:**
- Create: `src/lib/theme.ts`, `tests/unit/theme.test.ts`
- Modify: `src/layouts/Base.astro`, `playwright.config.ts`

- [ ] **Step 1: Pin the existing Playwright projects to dark**

Playwright emulates `prefers-color-scheme: light` by default. Once Task 3 lands, the existing `desktop` and `mobile` projects would silently turn light. In `playwright.config.ts`, add `colorScheme: 'dark'` to the `use` of both projects. Run `npx playwright test`: expect 31 passed, with no snapshot changes (the site is still dark-only).

- [ ] **Step 2: Write the failing test `tests/unit/theme.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { effectiveTheme, readSavedTheme, setTheme, THEME_COLOR, THEME_KEY, themeBootScript } from '@/lib/theme';

function fakeStorage(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}
function fakeDoc() {
  const metas = [{ content: '' }, { content: '' }];
  return {
    documentElement: { dataset: {} as Record<string, string> },
    querySelectorAll: (sel: string) => (sel === 'meta[name="theme-color"]' ? metas : []),
    metas,
  };
}

describe('readSavedTheme', () => {
  it('returns a saved light or dark choice', () => {
    expect(readSavedTheme(fakeStorage({ [THEME_KEY]: 'light' }))).toBe('light');
    expect(readSavedTheme(fakeStorage({ [THEME_KEY]: 'dark' }))).toBe('dark');
  });
  it('ignores anything else and survives blocked storage', () => {
    expect(readSavedTheme(fakeStorage({ [THEME_KEY]: 'sepia' }))).toBeNull();
    expect(readSavedTheme(fakeStorage())).toBeNull();
    const blocked = { getItem: () => { throw new Error('blocked'); } };
    expect(readSavedTheme(blocked)).toBeNull();
  });
});

describe('effectiveTheme', () => {
  it('prefers the saved choice, else the OS', () => {
    expect(effectiveTheme('dark', true)).toBe('dark');
    expect(effectiveTheme(null, true)).toBe('light');
    expect(effectiveTheme(null, false)).toBe('dark');
  });
});

describe('setTheme', () => {
  it('pins the theme, saves it and updates both theme-color metas', () => {
    const doc = fakeDoc();
    const storage = fakeStorage();
    setTheme('light', doc as never, storage);
    expect(doc.documentElement.dataset.theme).toBe('light');
    expect(storage.data.get(THEME_KEY)).toBe('light');
    expect(doc.metas.map((m) => m.content)).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
  });
});

describe('themeBootScript', () => {
  it('applies a saved choice before paint and leaves the OS in charge otherwise', () => {
    const run = (saved: Record<string, string>) => {
      const doc = fakeDoc();
      new Function('document', 'localStorage', themeBootScript)(doc, fakeStorage(saved));
      return doc;
    };
    expect(run({ [THEME_KEY]: 'light' }).documentElement.dataset.theme).toBe('light');
    expect(run({}).documentElement.dataset.theme).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run it and watch it fail**

Run: `npm test -- tests/unit/theme.test.ts`
Expected: FAIL, because `@/lib/theme` cannot be resolved.

- [ ] **Step 4: Write `src/lib/theme.ts`**

```ts
/**
 * Light and dark themes. With no saved choice the OS decides through CSS alone
 * (`color-scheme: light dark` and `light-dark()` tokens). A saved choice pins `html[data-theme]`.
 */
export type Theme = 'light' | 'dark';
export const THEME_KEY = 'postgres-guru:theme';
/** Page background per theme, for `<meta name="theme-color">`. Keep in step with --bg in tokens.css. */
export const THEME_COLOR: Record<Theme, string> = { light: '#f7f6f2', dark: '#0b0f14' };

interface ReadableStorage {
  getItem(key: string): string | null;
}
interface WritableStorage extends ReadableStorage {
  setItem(key: string, value: string): void;
}
interface ThemeDocument {
  documentElement: { dataset: DOMStringMap | Record<string, string> };
  querySelectorAll(selector: string): ArrayLike<{ content: string }>;
}

export function readSavedTheme(storage: ReadableStorage): Theme | null {
  try {
    const v = storage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export const effectiveTheme = (saved: Theme | null, prefersLight: boolean): Theme =>
  saved ?? (prefersLight ? 'light' : 'dark');

export function setTheme(theme: Theme, doc: ThemeDocument = document, storage: WritableStorage = localStorage) {
  doc.documentElement.dataset.theme = theme;
  for (const meta of Array.from(doc.querySelectorAll('meta[name="theme-color"]'))) meta.content = THEME_COLOR[theme];
  try {
    storage.setItem(THEME_KEY, theme);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}

/**
 * Runs inline in <head> before first paint: applies a saved choice, nothing else.
 * Kept tiny and dependency-free; tests/unit/theme.test.ts runs it against fakes.
 */
export const themeBootScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;var c=${JSON.stringify(THEME_COLOR)}[t];document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=c})}}catch(e){}`;
```

The test's `fakeDoc().querySelectorAll` returns an array, and the boot script calls `.forEach` on it, which arrays have. Real `NodeList`s have `.forEach` too.

- [ ] **Step 5: Run the test**

Run: `npm test -- tests/unit/theme.test.ts`. Expected: 5 passed.

- [ ] **Step 6: Wire it into `src/layouts/Base.astro`**

- Add `import { THEME_COLOR, themeBootScript } from '@/lib/theme';` to the frontmatter.
- Replace `<meta name="theme-color" content="#090e18" />` with:

```astro
<meta name="theme-color" content={THEME_COLOR.light} media="(prefers-color-scheme: light)" />
<meta name="theme-color" content={THEME_COLOR.dark} media="(prefers-color-scheme: dark)" />
<script is:inline set:html={themeBootScript} />
```

The script must come after both metas, which it updates, and before any stylesheet `<link>`. Astro injects bundled CSS at the end of `<head>`, so placing the script right after the metas is enough.

- [ ] **Step 7: Verify and commit**

Run `npm run verify`. Expected: everything passes, with 31 Playwright tests and no snapshot change. The style walker skips `meta` and `script`.

```bash
npm run format
git add src/lib/theme.ts tests/unit/theme.test.ts src/layouts/Base.astro playwright.config.ts
git commit -m "Add theme plumbing: saved choice, boot script, theme-color per scheme"
```

---

### Task 2: Palette rules as a failing test

The approved palettes come with rules. This task writes them as a test that reads the colours from the CSS. It fails until Tasks 3 and 4 add the light values.

**Files:**
- Create: `tests/unit/color.ts`, `tests/unit/palette.test.ts`

- [ ] **Step 1: Write `tests/unit/color.ts`**

```ts
/** Colour maths for the palette tests: hex parsing, WCAG 2 contrast ratio, CIE76 ΔE in CIELAB (D65). */
export const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const lab = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
export const deltaE = (a: string, b: string) => {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/**
 * Read `--name: light-dark(#light, #dark)` declarations from a CSS file.
 * Returns name → { light, dark }. A value that refers to another token (`var(--warn)`) is resolved
 * through the same map.
 */
export function readThemedTokens(css: string): Map<string, { light: string; dark: string }> {
  const out = new Map<string, { light: string; dark: string }>();
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)\s*;/g)) {
    out.set(m[1], { light: m[2], dark: m[3] });
  }
  const resolve = (v: string, theme: 'light' | 'dark'): string => {
    const ref = v.match(/^var\((--[\w-]+)\)$/);
    return ref ? resolve(out.get(ref[1])?.[theme] ?? v, theme) : v;
  };
  for (const [k, v] of out) out.set(k, { light: resolve(v.light, 'light'), dark: resolve(v.dark, 'dark') });
  return out;
}
```

- [ ] **Step 2: Write `tests/unit/palette.test.ts`**

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lessons } from '@/lessons';
import { contrast, deltaE, readThemedTokens } from './color';

const tokens = readThemedTokens(readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8'));
const stage = readThemedTokens(readFileSync(new URL('../../src/styles/iso.css', import.meta.url), 'utf8'));
const all = new Map([...tokens, ...stage]);
const themes = ['light', 'dark'] as const;
const get = (name: string, theme: (typeof themes)[number]) => {
  const v = all.get(name)?.[theme];
  if (!v || !v.startsWith('#')) throw new Error(`${name} has no ${theme} hex value`);
  return v;
};

/** Text tokens and the surfaces they are drawn on. Each pair needs 4.5:1 (WCAG AA, normal text). */
const TEXT = ['--text', '--text-2', '--text-muted', '--accent', '--warn', '--danger', '--info', '--chunk', '--key', '--frozen'];
const SURFACES = ['--bg', '--bg-raise', '--surface', '--surface-2'];
const PAIRS: [string, string][] = [
  ...TEXT.flatMap((t) => SURFACES.map((s) => [t, s] as [string, string])),
  ['--tok-str', '--code-bg'],
  ['--tok-com', '--code-bg'],
  ['--info', '--code-bg'],
  ['--warn', '--code-bg'],
  ['--accent-ink', '--accent'],
  ['--accent-ink', '--accent-hover'],
  ['--stage-floor-label', '--stage-slab-top'],
  ['--stage-slot', '--stage-slab-top'],
];
const KINDS = ['live', 'new', 'dead', 'redirect', 'frozen', 'pointer', 'header', 'chunk', 'future', 'txn', 'snapshot', 'key', 'neutral'];

describe.each(themes)('%s theme', (theme) => {
  it.each(PAIRS)('%s on %s reads at 4.5:1', (fg, bg) => {
    expect(contrast(get(fg, theme), get(bg, theme))).toBeGreaterThanOrEqual(4.5);
  });

  it('control borders reach 3:1 on the page and on surfaces', () => {
    for (const bg of ['--bg', '--surface']) expect(contrast(get('--line-strong', theme), get(bg, theme))).toBeGreaterThanOrEqual(3);
  });

  it.each(KINDS)('a flat label on a %s block reads at 4.5:1', (kind) => {
    expect(contrast(get(`--kind-${kind}-on`, theme), get(`--kind-${kind}-top`, theme))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(KINDS)('a %s block stands out from the floor', (kind) => {
    expect(deltaE(get(`--kind-${kind}-top`, theme), get('--stage-slab-top', theme))).toBeGreaterThanOrEqual(12);
  });

  // Two kinds drawn in the same lesson must not look alike. live and expiring share colours on
  // purpose (expiring adds a dashed outline), so expiring is not a colour of its own.
  const pairs = new Set<string>();
  for (const l of lessons) {
    const kinds = [...new Set(l.scene.steps.flatMap((s) => s.blocks.map((b) => b.kind)))].filter((k) => k !== 'expiring').sort();
    for (let i = 0; i < kinds.length; i++) for (let j = i + 1; j < kinds.length; j++) pairs.add(`${kinds[i]}|${kinds[j]}`);
  }
  it.each([...pairs].map((p) => p.split('|')))('%s and %s look different (ΔE ≥ 15)', (a, b) => {
    expect(deltaE(get(`--kind-${a}-top`, theme), get(`--kind-${b}-top`, theme))).toBeGreaterThanOrEqual(15);
  });
});
```

- [ ] **Step 3: Run it and watch it fail**

Run: `npm test -- tests/unit/palette.test.ts`
Expected: FAIL with "--text has no light hex value" (and similar), because no token uses `light-dark()` yet.

- [ ] **Step 4: Commit the failing test as skipped**

So that `verify` stays green until Tasks 3 and 4 land, change the top-level call to `describe.skip.each(themes)` and add the comment `// Enabled in Task 4, once tokens.css and iso.css carry light-dark() values.` above it.

```bash
npm run format
git add tests/unit/color.ts tests/unit/palette.test.ts
git commit -m "Add the palette rules as a test (skipped until the light values land)"
```

---

### Task 3: Theme tokens and the new palettes

**Files:**
- Modify: `src/styles/tokens.css`, `src/styles/base.css`, `src/pages/index.astro`, `src/components/lesson/LessonPlayer.astro`, `src/components/lesson/Inspector.astro`, `src/lib/theme.ts` (only if --bg differs from THEME_COLOR), `playwright.config.ts`

- [ ] **Step 1: Replace the colour part of `src/styles/tokens.css`**

Keep the type scale, shape, layout and motion tokens as they are. Remove every `--*-rgb` channel token. Replace the header comment and the colour tokens with:

```css
/*
 * Design tokens. Components use only these names (and the stage variables in iso.css).
 * Every colour is light-dark(<light>, <dark>): with no saved choice the OS decides; a saved choice sets
 * html[data-theme], which pins color-scheme (src/lib/theme.ts). Palettes approved 2026-12-15;
 * tests/unit/palette.test.ts enforces the contrast rules, so run `npm test` after changing a colour.
 * Colours with alpha: color-mix(in srgb, var(--token) N%, transparent).
 * Fonts: --font-sans and --font-mono come from Astro's fonts API (astro.config.mjs).
 */
:root {
  color-scheme: light dark;

  /* Surfaces, back to front */
  --bg: light-dark(#f7f6f2, #0b0f14);
  --bg-raise: light-dark(#fbfaf7, #0f141a);
  --surface: light-dark(#ffffff, #131a21);
  --surface-2: light-dark(#efede7, #19212a);
  --code-bg: light-dark(#f2f0ea, #080b0f);
  --line: light-dark(#e3dfd6, #212a34);
  /* Borders of controls (buttons, inputs): 3:1 on --bg and --surface */
  --line-strong: light-dark(#8f8a7e, #5f6b7a);
  /* Dot grid behind stages */
  --grid-dot: light-dark(#78705f, #94a3b8);

  /* Text */
  --text: light-dark(#191e25, #e8ecf1);
  --text-2: light-dark(#3b4450, #bac3ce);
  --text-muted: light-dark(#5a6470, #8d98a6);

  /* Accent: links, primary button, current step */
  --accent: light-dark(#0f766e, #5eead4);
  --accent-hover: light-dark(#115e59, #8ff3e3);
  --accent-ink: light-dark(#ffffff, #042f2a);

  /* Signals (row states, links on the stage, SQL tokens) */
  --warn: light-dark(#a35208, #fbbf24);
  --danger: light-dark(#be123c, #fb7185);
  --info: light-dark(#0369a1, #7dd3fc);
  --chunk: light-dark(#3f6212, #bef264);
  --key: light-dark(#9a3412, #fdba74);
  --frozen: light-dark(#1e40af, #dbeafe);
  --tok-str: light-dark(#047857, #a7f3d0);
  --tok-com: light-dark(#5f6873, #7b8796);
```

The closing brace comes after the existing non-colour tokens. Then add the theme pins right after the `:root` block:

```css
:root[data-theme='light'] {
  color-scheme: light;
}
:root[data-theme='dark'] {
  color-scheme: dark;
}
```

- [ ] **Step 2: Replace every channel-token use with `color-mix`**

These are all the uses (find them with `grep -rn "rgb(var(--" src`). Keep the percentages:

- `src/pages/index.astro` hero:
  - `rgb(var(--accent-rgb) / 0.08)` → `color-mix(in srgb, var(--accent) 8%, transparent)`;
  - `rgb(var(--grid-dot-rgb) / 0.09)` → `color-mix(in srgb, var(--grid-dot) 9%, transparent)`.
- `src/components/lesson/LessonPlayer.astro` `.stage-card`: accent 7%, grid-dot 12%.
- `src/components/lesson/Inspector.astro`:
  - row flash: accent 14%;
  - frozen pill border: `color-mix(in srgb, var(--frozen) 45%, transparent)`;
  - warning pill background: warn 10%.
- `src/styles/iso.css` has four channel uses. Task 4 rewrites them, so leave iso.css alone here. It keeps working, because iso.css defines its own `--stage-tile-rgb`. The two `--warn-rgb` uses in iso.css would break, though, so change just those two lines now to `color-mix(in srgb, var(--warn) 45%, transparent)` and `… 60% …`.

Then check that nothing refers to the removed tokens: `grep -rn -- "--\(accent\|grid-dot\|frozen\|warn\)-rgb" src` must print nothing.

- [ ] **Step 3: Add light Playwright projects**

In `playwright.config.ts`, after the two dark projects:

```ts
    { name: 'desktop-light', use: { viewport: { width: 1440, height: 900 }, colorScheme: 'light' } },
    {
      name: 'mobile-light',
      use: { viewport: { width: 375, height: 812 }, hasTouch: true, colorScheme: 'light' },
      testIgnore: /stage\.spec\.ts/,
    },
```

The stage spec keeps running on `desktop` (dark). It also runs on `desktop-light` because nothing ignores it there; that is intended, since the light stage needs its own baseline.

- [ ] **Step 4: Check the light theme by eye before recording anything**

Run `npm run dev` (it is probably already running on 4321) and open the site with the OS in light mode, or emulate it: Playwright `colorScheme: 'light'`, or Chrome DevTools rendering emulation.

At 1440 and 375, look at the home page, the lessons page, `update-writes-new-row`, `gist-exclusion` and `/nope`. Page chrome should be on paper. The stage is still dark-coloured here (Task 4 fixes it); that is expected.

Any element still dark on paper reads a raw colour that Phase 1 missed. Fix it with a token and note it.

- [ ] **Step 5: Review and record the snapshots**

Run `npx playwright test`.

- Dark projects: page chrome diffs are expected, because the dark palette changed (`--bg`, surfaces, lines, `--line-strong`, `--tok-com`). Stage diffs in dark are not expected, because iso.css is unchanged except for the two `--warn` mixes, which produce the same colour. Confirm in the diff images that only page chrome changed.
- Light projects: all new.

Then run `npx playwright test --update-snapshots` and run `npx playwright test` twice more; both runs must pass.

- [ ] **Step 6: Verify and commit**

Run `npm run verify`. The palette test is still skipped.

```bash
npm run format
git add -A src/styles src/pages src/components playwright.config.ts tests/e2e/__screenshots__
git commit -m "Add the light theme tokens and the new dark palette

Re-recorded: every page snapshot in dark (new surfaces, lines and code colours) and new light baselines."
```

---

### Task 4: Stage colours for both themes

**Files:**
- Modify: `src/styles/iso.css`, `tests/unit/palette.test.ts`

- [ ] **Step 1: Replace the `:root` block at the top of `src/styles/iso.css`**

Leave every rule after the `:root` block as it is, except for the edits in Step 2.

```css
:root {
  --stage-slab-top: light-dark(#ebe8e0, #121820);
  --stage-slab-edge: light-dark(#cdc8bc, #26303c);
  --stage-slab-left: light-dark(#dedad0, #0e131a);
  --stage-slab-right: light-dark(#d2cdc2, #0a0e13);
  --stage-tile: light-dark(#78705f, #8c96a5);
  --stage-slot: light-dark(#655f53, #808a98);
  --stage-floor-label: light-dark(#5f5a50, #8a94a2);
  --stage-block-edge: light-dark(rgba(40, 32, 20, 0.35), rgba(6, 10, 18, 0.55));

  --kind-live-top: light-dark(#2dd4bf, #5eead4);
  --kind-live-left: light-dark(#14b8a6, #14b8a6);
  --kind-live-right: light-dark(#0d9488, #0d6e66);
  --kind-live-on: light-dark(#042f2a, #042f2a);
  --kind-new-top: light-dark(#fbbf24, #fcd34d);
  --kind-new-left: light-dark(#f59e0b, #f59e0b);
  --kind-new-right: light-dark(#d97706, #a8590b);
  --kind-new-on: light-dark(#422006, #422006);
  --kind-dead-top: light-dark(#ebc5cc, #3a4660);
  --kind-dead-left: light-dark(#dba7b1, #2a3349);
  --kind-dead-right: light-dark(#c98d99, #1b2234);
  --kind-dead-on: light-dark(#881337, #fda4af);
  --kind-redirect-top: light-dark(#38bdf8, #7dd3fc);
  --kind-redirect-left: light-dark(#0ea5e9, #38bdf8);
  --kind-redirect-right: light-dark(#0284c7, #0369a1);
  --kind-redirect-on: light-dark(#082f49, #082f49);
  --kind-frozen-top: light-dark(#93c5fd, #93c5fd);
  --kind-frozen-left: light-dark(#60a5fa, #60a5fa);
  --kind-frozen-right: light-dark(#2563eb, #2563eb);
  --kind-frozen-on: light-dark(#1e3a8a, #1e3a8a);
  --kind-pointer-top: light-dark(#94a3b8, #cbd5e1);
  --kind-pointer-left: light-dark(#7c8aa0, #94a3b8);
  --kind-pointer-right: light-dark(#64748b, #64748b);
  --kind-pointer-on: light-dark(#0f172a, #0f172a);
  --kind-header-top: light-dark(#64748b, #64748b);
  --kind-header-left: light-dark(#556274, #475569);
  --kind-header-right: light-dark(#475569, #334155);
  --kind-header-on: light-dark(#ffffff, #ffffff);
  --kind-chunk-top: light-dark(#a3e635, #bef264);
  --kind-chunk-left: light-dark(#84cc16, #84cc16);
  --kind-chunk-right: light-dark(#65a30d, #4d7c0f);
  --kind-chunk-on: light-dark(#1a2e05, #1a2e05);
  --kind-future-top: light-dark(#fdecc8, #3d3115);
  --kind-future-left: light-dark(#f7dca0, #2e2410);
  --kind-future-right: light-dark(#eec97a, #211a0b);
  --kind-future-on: light-dark(#92400e, #fbbf24);
  --kind-txn-top: light-dark(#bae6fd, #bae6fd);
  --kind-txn-left: light-dark(#7dd3fc, #38bdf8);
  --kind-txn-right: light-dark(#38bdf8, #0b5c8c);
  --kind-txn-on: light-dark(#082f49, #082f49);
  --kind-snapshot-top: light-dark(#dfc596, #ece5d8);
  --kind-snapshot-left: light-dark(#cfb07a, #cfc6b5);
  --kind-snapshot-right: light-dark(#b8975e, #a89e8b);
  --kind-snapshot-on: light-dark(#422006, #292524);
  --kind-key-top: light-dark(#fb923c, #fdba74);
  --kind-key-left: light-dark(#f97316, #f97316);
  --kind-key-right: light-dark(#ea580c, #9a3412);
  --kind-key-on: light-dark(#431407, #431407);
  --kind-neutral-top: light-dark(#b8b4aa, #34302b);
  --kind-neutral-left: light-dark(#a29e94, #2a2723);
  --kind-neutral-right: light-dark(#8c887e, #201e1b);
  --kind-neutral-on: light-dark(#1c1917, #d6d3d1);
}
```

Dark values that change on purpose:
- `neutral`: it was identical to `header`, so the GiST, partitioning, connection-pooling and major-upgrades legends showed two identical swatches;
- `snapshot`: warm, so it no longer looks like `frozen` or `txn`;
- `frozen`: a clear blue (`#93c5fd`) in both themes, so it differs from sessions (`txn`), which share lessons with it;
- `header-on`: white, because the old ink was 4.3:1;
- the floor: neutral ink, with brighter labels and tile numbers.

`future-on` was `var(--warn)` in dark; it is now the literal `#fbbf24`, so the palette test can read it.

- [ ] **Step 2: Update the rules that used channel tokens and the old comment**

- `.iso-tile`:
  - `fill: color-mix(in srgb, var(--stage-tile) 3.5%, transparent);`
  - `stroke: color-mix(in srgb, var(--stage-tile) 16%, transparent);`
- Remove `--stage-tile-rgb`.
- Rewrite the file's header comment: every stage colour is `light-dark(<light>, <dark>)`; colours with alpha use `color-mix`; `npm test` checks label ink, floor contrast and kind distinctness.
- `grep -n "rgb(var(--" src/styles/iso.css` must print nothing.

- [ ] **Step 3: Enable the palette test**

In `tests/unit/palette.test.ts`, change `describe.skip.each` back to `describe.each` and remove the comment. Run `npm test -- tests/unit/palette.test.ts`. Expected: every case passes. These values were checked by script before this plan was written. If a case fails, the message names the pair: stop and report it rather than changing a value on your own.

- [ ] **Step 4: Check both stages by eye**

On the dev server, in both themes at 1440 wide, step through `update-writes-new-row`, `gist-exclusion` (header and neutral now differ), `checkpoints`, `xid-wraparound` (frozen and snapshot), `toast` and `connection-pooling`. Check that every legend swatch matches its blocks and every flat label reads. Save a screenshot of each to the scratchpad and look at them.

- [ ] **Step 5: Review and record**

Run `npx playwright test`. Expected diffs:

- every stage snapshot, in both themes;
- the legend swatches on the `lesson` page snapshots;
- the hero stage on `home`.

Nothing else should differ. Record with `--update-snapshots`, then run twice more; both runs must pass.

- [ ] **Step 6: Verify and commit**

```bash
npm run verify
npm run format
git add src/styles/iso.css tests/unit/palette.test.ts tests/e2e/__screenshots__
git commit -m "Give every stage colour a light variant; make neutral, snapshot and frozen distinct

Re-recorded: stage snapshots in both themes, legend swatches on the lesson page, hero stage on home."
```

---

### Task 5: Theme toggle in the header

**Files:**
- Create: `src/components/ui/ThemeToggle.astro`, `tests/e2e/theme.spec.ts`
- Modify: `src/components/ui/Icon.astro`, `src/components/layout/SiteHeader.astro`

- [ ] **Step 1: Write the failing e2e test `tests/e2e/theme.spec.ts`**

```ts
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
```

The "before first paint" test checks what actually prevents a flash: the inline boot script comes before every stylesheet and `<style>` in `<head>`. The `<Font>` components emit `<style>` tags, so the script must sit above them too. If Astro hoists a stylesheet above it, move the script to the top of `<head>`, right after `<meta charset>`.

Run `npx playwright test tests/e2e/theme.spec.ts`. Expected: the toggle tests FAIL (there is no button yet). The first test already passes after Task 3.

- [ ] **Step 2: Add the icons**

In `src/components/ui/Icon.astro`, extend the `name` union with `'sun' | 'moon'` and add these paths (Lucide geometry, 24px grid, stroked):

```ts
  sun: 'M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
```

- [ ] **Step 3: Write `src/components/ui/ThemeToggle.astro`**

```astro
---
/**
 * Dark theme on/off. Pressed means dark. With no saved choice it shows the OS theme; a click saves a
 * choice (src/lib/theme.ts). The tooltip mirrors the accessible name.
 */
import Icon from './Icon.astro';
---

<span class="theme-toggle">
  <button class="icon-btn" type="button" aria-label="Dark theme" aria-pressed="true" aria-describedby="theme-tip" data-theme-toggle>
    <Icon name="moon" class="theme-toggle__moon" />
    <Icon name="sun" class="theme-toggle__sun" />
  </button>
  <span class="theme-toggle__tip" role="tooltip" id="theme-tip">Dark theme</span>
</span>

<script>
  import { effectiveTheme, readSavedTheme, setTheme } from '@/lib/theme';

  const button = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  const prefersLight = matchMedia('(prefers-color-scheme: light)');
  const current = () => effectiveTheme(readSavedTheme(localStorage), prefersLight.matches);
  const show = () => button?.setAttribute('aria-pressed', String(current() === 'dark'));
  show();
  prefersLight.addEventListener('change', show);
  button?.addEventListener('click', () => {
    setTheme(current() === 'dark' ? 'light' : 'dark');
    show();
  });
</script>

<style>
  .theme-toggle {
    position: relative;
    display: inline-flex;
  }
  .theme-toggle :global(.theme-toggle__sun) {
    display: none;
  }
  [aria-pressed='false'] :global(.theme-toggle__sun) {
    display: block;
  }
  [aria-pressed='false'] :global(.theme-toggle__moon) {
    display: none;
  }
  .theme-toggle__tip {
    position: absolute;
    top: calc(100% + 6px);
    left: 50%;
    translate: -50% 0;
    padding: 4px 8px;
    border-radius: var(--r-1);
    background: var(--text);
    color: var(--bg);
    font: 500 0.75rem/1.4 var(--font-mono);
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--t-fast);
  }
  .theme-toggle:hover .theme-toggle__tip,
  .theme-toggle:focus-within .theme-toggle__tip {
    opacity: 1;
  }
</style>
```

The tooltip is always in the accessibility tree; it is hidden visually with `opacity: 0`, so `getByRole('tooltip')` finds it. A button with `aria-pressed` keeps one constant name, and the pressed state says which theme is on.

- [ ] **Step 4: Put it in the header**

In `src/components/layout/SiteHeader.astro`, import `ThemeToggle` and render `<ThemeToggle />` inside `<nav class="site-nav">`, just before the Continue button. At ≤ 520px the text links hide (as today) and the toggle stays.

- [ ] **Step 5: Run the tests**

Run `npx playwright test tests/e2e/theme.spec.ts tests/e2e/a11y.spec.ts`. Expected: all pass on all four projects; axe now also runs in light.

Then run the full suite. The header snapshots change, because a new button appears in every page snapshot. Confirm that nothing else changed, then record and run twice more.

- [ ] **Step 6: Check by hand at 375 and 1440**

The header fits on one line at 375. Hover and focus show the tooltip. A click flips the theme with no layout shift. Reloading keeps the choice.

- [ ] **Step 7: Verify and commit**

```bash
npm run verify
npm run format
git add src/components/ui src/components/layout tests/e2e/theme.spec.ts tests/e2e/__screenshots__
git commit -m "Add a theme toggle to the header

Re-recorded: page snapshots in all four projects (new header button)."
```

---

### Task 6: Spacing scale

**Files:**
- Modify: `src/styles/tokens.css`, `src/styles/base.css`, every `.astro` file under `src/components/` and `src/pages/` that sets spacing.

- [ ] **Step 1: Add the scale to `tokens.css`** (after the shape tokens)

```css
  /* Spacing: a 4/8 scale. Use these for padding, margin, gap and offsets. */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-7: 32px;
  --space-8: 40px;
  --space-9: 48px;
  --space-10: 64px;
  --space-11: 96px;
```

The spec listed `--space-1 … --space-9`. Today's layout also uses 40, 64 and 96 px, so the scale has 11 steps.

- [ ] **Step 2: Replace spacing values**

In `padding*`, `margin*`, `gap`, `row-gap`, `column-gap`, `inset`/`top`/`right`/`bottom`/`left` and `scroll-margin` / `scroll-padding`, replace each px value with its token. Values that are not on the scale move to the nearest step, as follows:

| px | token | px | token |
|---|---|---|---|
| 2, 3 | leave as is (hairline offsets) | 22 | `--space-6` (24) |
| 4 | `--space-1` | 24 | `--space-6` |
| 6 | `--space-2` (8) | 28 | `--space-7` (32) |
| 8 | `--space-2` | 32 | `--space-7` |
| 10 | `--space-3` (12) | 40 | `--space-8` |
| 12 | `--space-3` | 48 | `--space-9` |
| 14 | `--space-4` (16) | 56 | `--space-10` (64) |
| 16 | `--space-4` | 64 | `--space-10` |
| 18 | `--space-4` (16) | 72, 80 | `--space-10` (64) |
| 20 | `--space-5` | 96, 112 | `--space-11` (96) |

Leave alone:
- borders, outlines and radii;
- widths, heights and the 44px targets;
- font sizes and line heights;
- media-query breakpoints;
- `clamp()` gutters (`--gutter`) and `calc()` expressions that involve `--header-h`;
- the stage card's legend offsets (16/20px), which position text over the SVG.

`grep -rnE "(padding|margin|gap|inset|top|left|right|bottom)[^;]*[0-9]+px" src/components src/pages src/styles/base.css` lists the candidates. Go through them file by file.

- [ ] **Step 3: Check by eye**

At 1440 and 375, in both themes, look at every page. Spacing should look a little more even and nothing should be cramped. Pay most attention to the lesson page's control row (44px targets intact), the inspector padding, and the header height (still `--header-h`). Save before and after screenshots of each page to the scratchpad and compare them.

- [ ] **Step 4: Review and record**

Run `npx playwright test`. Expect small layout shifts on every page, and no colour changes. Confirm in the diffs, record, and run twice more.

- [ ] **Step 5: Verify and commit**

```bash
npm run verify
npm run format
git add -A src tests/e2e/__screenshots__
git commit -m "Put spacing on a 4/8 scale of tokens

Re-recorded: page snapshots in all projects (spacing rounded to the scale)."
```

---

### Task 7: Docs and the final pass

**Files:**
- Modify: `CLAUDE.md`, `README.md`, `.claude/skills/new-lesson/SKILL.md`, `docs/superpowers/specs/2026-12-15-redesign-design.md`

- [ ] **Step 1: CLAUDE.md**

- Replace "Dark-first" in the design rules with: "Dark is the default; a light theme follows the OS, and a header toggle saves a choice (`src/lib/theme.ts`). Every colour token is `light-dark(<light>, <dark>)` in `tokens.css` or `iso.css`. Never add a colour that exists in one theme only."
- Add: "`npm test` checks the palettes: text 4.5:1 on every surface, control borders 3:1, flat-label ink 4.5:1 on its block, every block distinct from the floor, and any two kinds that share a lesson ΔE ≥ 15. A new kind needs both themes."
- Add the spacing scale rule: "Spacing uses `--space-1 … --space-11` (4/8 scale); no raw px for padding, margin or gap."
- Update the kind recipe: the four `--kind-<kind>-*` variables are `light-dark()` pairs.
- In "Visual regression tests", say that the projects are `desktop`, `mobile` (dark) and `desktop-light`, `mobile-light`, and that the stage spec runs on both desktop projects.

- [ ] **Step 2: README.md and the new-lesson skill**

- README: mention the two themes in one line.
- Skill: in the kind step, say a new kind needs light and dark values and must pass `npm test`.

- [ ] **Step 3: Spec**

In the spec's Phase 2 section, add a line: "Done 2026-12-…: palettes as approved; the spacing scale has 11 steps; the greyscale screenshot check was replaced by the ΔE test in tests/unit/palette.test.ts; the type scale is unchanged (16px body is inside the 16–17px range, and both themes read well at it); `frozen` is `#93c5fd` in both themes so it differs from `txn`."

- [ ] **Step 4: Final pass**

Run `npm run verify`. Then, on the dev server at 1440 and 375, check in both themes, switching with the toggle:

- home: the hero loop and its pause button;
- the lessons page with some saved progress;
- `update-writes-new-row`: step, play, inspector;
- `gist-exclusion`;
- `toast`;
- `/nope`.

Confirm there is no horizontal scroll at 375, focus rings are visible on every control in both themes, and the theme survives a reload. Save screenshots to the scratchpad and look at them.

- [ ] **Step 5: Commit**

```bash
npm run format
git add CLAUDE.md README.md .claude/skills/new-lesson/SKILL.md docs/superpowers/specs/2026-12-15-redesign-design.md
git commit -m "Document themes, palette rules and the spacing scale"
```

---

## After Phase 2

Write the Phase 3 plan (header search dialog, home page, lessons page filters and jump bar, lesson page with the course drawer, mobile pinned controls) from the spec's Phase 3 section.
