# Redesign Phase 3: Pages and UX — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the site the navigation and page flows from the spec's Phase 3:
- a search dialog (⌘K);
- a home page with a continue card and module progress;
- a lessons page with a jump bar and status filters;
- lesson pages with a course drawer, prerequisite links, a SQL copy button, previous and next lessons, and mobile controls pinned to the bottom of the screen.

**Architecture:** Pure logic lives in `src/lib/` and is unit-tested first:
- `course.ts`: groups, status, counts, module progress;
- `search.ts`: the index and ranking;
- `progress-ui.ts`: progress marks in the DOM, shared by the lessons page, the drawer and the home cards.

Dialogs (search, course drawer) are native `<dialog>` opened with `showModal()`, which gives focus containment, Esc, and an inert page behind it. Behaviour gets Playwright tests, written before the code. Snapshots are re-recorded per task after reviewing the diffs.

**Tech Stack:** Astro 7.5 (static), TypeScript strict, no UI framework, Vitest, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, Phase 3.

**Decisions taken where the spec is open** (each one is the simpler choice and fits the spec):
- The search index is a static endpoint, `/search.json`, fetched the first time the dialog opens. It is about 31 KB (11 KB gzipped), so it is not inlined into every page.
- Search uses the ARIA combobox pattern: the input has `role="combobox"` and the results are a `role="listbox"` with `aria-activedescendant`.
- The course drawer is a `<dialog>` styled as a left panel. A backdrop click closes it.
- The lesson page keeps the one-sentence summary under the title. It defines the lesson's term, and on mobile it costs about 3 lines.
- On mobile the step list sits in a `<details>`, closed by default. On desktop the script opens it and hides its summary.
- The status filter on the lessons page is not stored in the URL or in storage. It resets on each visit.

**Ground rules for every task**

- Work on a new branch `redesign-phase-3` from `main`. Make one commit per task; run `npm run format` first. End commit messages with the repo's Co-Authored-By line.
- `npm run verify` (astro check, Prettier, Vitest, Playwright over 4 projects) must pass at the end of every task.
- Write tests before code: unit tests for `src/lib/`, e2e tests for behaviour. Run each new test and see it fail before implementing.
- When a task changes the look on purpose, follow this order:
  1. run the suite;
  2. open the diffs in `test-results/` and confirm every change is one this task intends;
  3. re-record with `npx playwright test --update-snapshots=all`;
  4. run the suite twice more;
  5. name what changed in the commit message.
  Never re-record a diff you cannot explain.
- Seed progress in e2e tests with `page.addInitScript`, writing `postgres-guru:progress:v1`. Use the helper in Task 1 Step 6.
- Every new control has a hover, press and visible focus state, uses tokens (colours `light-dark()`, spacing `--space-*`), is at least 44px, and works in both themes. Motion must mean a database change, so dialogs fade or slide only when the reader has not asked for reduced motion.
- Check behaviour in a real browser at 1440 and 375, in both themes, before calling a task done. Use a throwaway Playwright script against the dev server on 4321, delete it afterwards, and save PNGs to the session scratchpad.

---

## File map

```
src/lib/course.ts                       new: courseGroups, lessonStatus, statusCounts, moduleProgress
src/lib/search.ts                       new: SearchEntry, buildSearchIndex, searchLessons
src/lib/progress-ui.ts                  new: mountProgressMarks (from the lessons page script)
src/lib/iso/player.ts                   ignore keys while a modal dialog is open; open the step list on desktop
src/pages/search.json.ts                new: static search index
src/components/ui/Icon.astro            + search, x, copy, list, chevron-down
src/components/ui/SearchDialog.astro    new
src/components/layout/SiteHeader.astro  + search button
src/components/home/ContinueCard.astro  new
src/components/home/ModuleGrid.astro    new
src/components/course/JumpBar.astro     new
src/components/course/StatusFilter.astro new
src/components/course/CourseOutline.astro new (drawer content)
src/components/lesson/CourseDrawer.astro new
src/components/lesson/LessonHeader.astro crumbs + Course button, meta line, prerequisite disclosure
src/components/lesson/SqlBlock.astro    + copy button
src/components/lesson/StepList.astro    wrapped in <details>
src/components/lesson/LessonPlayer.astro mobile order and pinned controls
src/components/lesson/LessonEnd.astro   previous / next pair
src/layouts/Base.astro                  lesson-order JSON gains title and total; SearchDialog mounted once
src/pages/index.astro                   continue card, module grid
src/pages/lessons/index.astro           jump bar, filters, uses progress-ui
src/pages/lessons/[slug].astro          drawer
src/pages/404.astro                     search button
tests/unit/course.test.ts, tests/unit/search.test.ts                       new
tests/e2e/fixtures.ts                                                       new: seedProgress
tests/e2e/progress.spec.ts, search.spec.ts, home.spec.ts,
  lessons-page.spec.ts, drawer.spec.ts, lesson-page.spec.ts                 new
tests/e2e/a11y.spec.ts                                                      + open dialogs
```

---

### Task 1: Course logic, shared progress marks

**Files:**
- Create: `src/lib/course.ts`, `tests/unit/course.test.ts`, `src/lib/progress-ui.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/progress.spec.ts`
- Modify: `src/pages/lessons/index.astro` (its script)

- [ ] **Step 1: Write the failing unit test `tests/unit/course.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { courseGroups, lessonStatus, moduleProgress, statusCounts } from '@/lib/course';
import type { LessonProgress } from '@/lib/progress';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';

const p = (step: number, total: number, done = false): LessonProgress => ({ step, max: step, total, done, at: 1 });

describe('courseGroups', () => {
  it('lists every module that has a lesson, in order, with course-wide numbers', () => {
    const groups = courseGroups(lessons, modules);
    expect(groups.map((g) => g.id)).toEqual(modules.filter((m) => lessons.some((l) => l.module === m.id)).map((m) => m.id));
    expect(groups.flatMap((g) => g.items.map((i) => i.n))).toEqual(lessons.map((_, i) => i + 1));
    expect(groups[0].items[0]).toMatchObject({ n: 1, lesson: lessons[0] });
  });
});

describe('lessonStatus', () => {
  it('is new, started or done', () => {
    expect(lessonStatus(undefined)).toBe('new');
    expect(lessonStatus(p(2, 8))).toBe('started');
    expect(lessonStatus(p(7, 8, true))).toBe('done');
  });
});

describe('statusCounts', () => {
  it('counts each status over the given slugs, ignoring unknown ones', () => {
    const store = { a: p(1, 8), b: p(7, 8, true), gone: p(1, 8) };
    expect(statusCounts(['a', 'b', 'c'], store)).toEqual({ all: 3, started: 1, done: 1, new: 1 });
  });
});

describe('moduleProgress', () => {
  it('gives done and started counts and a 0–1 fraction where a started lesson counts by steps reached', () => {
    const store = { a: p(7, 8, true), b: p(3, 8) };
    const m = moduleProgress(['a', 'b', 'c', 'd'], store);
    expect(m).toMatchObject({ total: 4, done: 1, started: 1 });
    // a = 1, b = (3 + 1) / 8 = 0.5, c = d = 0 → 1.5 / 4
    expect(m.fraction).toBeCloseTo(0.375);
  });
  it('is zero with nothing saved', () => {
    expect(moduleProgress(['a'], {})).toEqual({ total: 1, done: 0, started: 0, fraction: 0 });
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm test -- tests/unit/course.test.ts`. Expected: FAIL, because `@/lib/course` cannot be resolved.

- [ ] **Step 3: Write `src/lib/course.ts`**

```ts
import type { LessonProgress, ProgressStore } from './progress';
import type { Lesson, Module } from '@/lessons/types';

export interface CourseItem {
  lesson: Lesson;
  /** 1-based lesson number across the course. */
  n: number;
}
export interface CourseGroup extends Module {
  items: CourseItem[];
}

/** Modules in reading order with their lessons; modules without a published lesson are left out. */
export function courseGroups(lessons: Lesson[], modules: Module[]): CourseGroup[] {
  const numbered = lessons.map((lesson, i) => ({ lesson, n: i + 1 }));
  return modules
    .map((m) => ({ ...m, items: numbered.filter(({ lesson }) => lesson.module === m.id) }))
    .filter((g) => g.items.length > 0);
}

export type LessonStatus = 'new' | 'started' | 'done';

export const lessonStatus = (p: LessonProgress | undefined): LessonStatus => (p?.done ? 'done' : p ? 'started' : 'new');

export function statusCounts(slugs: string[], store: ProgressStore) {
  const counts = { all: slugs.length, started: 0, done: 0, new: 0 };
  for (const s of slugs) counts[lessonStatus(store[s])]++;
  return counts;
}

/** Done lessons count 1, started ones count the share of steps reached, so the bar moves as you read. */
export function moduleProgress(slugs: string[], store: ProgressStore) {
  let done = 0;
  let started = 0;
  let sum = 0;
  for (const s of slugs) {
    const p = store[s];
    if (p?.done) {
      done++;
      sum += 1;
    } else if (p) {
      started++;
      sum += Math.min(1, (p.max + 1) / p.total);
    }
  }
  return { total: slugs.length, done, started, fraction: slugs.length ? sum / slugs.length : 0 };
}
```

The test's `p()` sets `max` equal to `step`, so b contributes (3 + 1) / 8 = 0.5. Run the test: 6 passed.

- [ ] **Step 4: Pin today's progress marks with an e2e test, before the refactor**

Create `tests/e2e/fixtures.ts`:

```ts
import type { Page } from '@playwright/test';

/** Save reading progress before the page loads. Entries: slug → { step (0-based), total, done }. */
export async function seedProgress(page: Page, entries: Record<string, { step: number; total: number; done?: boolean }>) {
  const store = Object.fromEntries(
    Object.entries(entries).map(([slug, e], i) => [
      slug,
      { step: e.step, max: e.step, total: e.total, done: e.done ?? false, at: 1000 + i },
    ]),
  );
  await page.addInitScript((s) => localStorage.setItem('postgres-guru:progress:v1', s), JSON.stringify(store));
}
```

Create `tests/e2e/progress.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

test('the lessons page marks done and started lessons and counts per module', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true }, 'update-writes-new-row': { step: 2, total: 8 } });
  await page.goto('/lessons/');
  const done = page.locator('[data-progress-item="table-pages"]');
  await expect(done).toHaveAttribute('data-status', 'done');
  await expect(done.locator('[data-progress-label]')).toHaveText('Done');
  const started = page.locator('[data-progress-item="update-writes-new-row"]');
  await expect(started).toHaveAttribute('data-status', 'started');
  await expect(started.locator('[data-progress-label]')).toHaveText('Step 3 of 8');
  await expect(page.locator('#module-01 [data-module-done]')).toHaveText('· 1 of 6 done');
  await expect(page.locator('[data-progress-reset]')).toBeVisible();
});
```

Run it. It passes on today's code; it guards the refactor in Step 5.

- [ ] **Step 5: Move the lessons page script into `src/lib/progress-ui.ts`**

```ts
import { lessonStatus } from './course';
import { watchProgress } from './progress';

/**
 * Keep progress marks inside `root` current:
 * - [data-progress-item=slug] gets data-status = started | done;
 * - its [data-progress-label] reads "Done", "Step n of m", or its data-default;
 * - [data-module-done='["slug",…]'] reads "· n of m done" and hides at 0.
 * Used by the lessons page, the course drawer and the home module grid.
 */
export function mountProgressMarks(root: ParentNode = document) {
  const items = [...root.querySelectorAll<HTMLElement>('[data-progress-item]')];
  const modules = [...root.querySelectorAll<HTMLElement>('[data-module-done]')];
  if (!items.length && !modules.length) return;
  watchProgress((store) => {
    for (const item of items) {
      const p = store[item.dataset.progressItem ?? ''];
      const status = lessonStatus(p);
      if (status === 'new') delete item.dataset.status;
      else item.dataset.status = status;
      const label = item.querySelector<HTMLElement>('[data-progress-label]');
      if (label) label.textContent = p?.done ? 'Done' : p ? `Step ${p.step + 1} of ${p.total}` : (label.dataset.default ?? '');
    }
    for (const m of modules) {
      const slugs: string[] = JSON.parse(m.dataset.moduleDone ?? '[]');
      const done = slugs.filter((s) => store[s]?.done).length;
      m.hidden = done === 0;
      m.textContent = `· ${done} of ${slugs.length} done`;
    }
  });
}
```

In `src/pages/lessons/index.astro`:
- Replace the progress part of the `<script>` with `mountProgressMarks();`. Import it from `@/lib/progress-ui`.
- Keep the reset-button wiring and the `resetWrap` show/hide, which now uses its own small `watchProgress` call.
- Build `groups` with `courseGroups(lessons, modules)` instead of the inline map. The template reads `g.items` as `{ lesson, n }`, so rename `l` to `lesson` where `LessonRow` is rendered.

- [ ] **Step 6: Verify and commit**

Run `npm run verify`. Expected: all green, no snapshot change, and progress.spec passes on all 4 projects.

```bash
npm run format
git add src/lib/course.ts src/lib/progress-ui.ts tests/unit/course.test.ts tests/e2e/fixtures.ts tests/e2e/progress.spec.ts src/pages/lessons/index.astro
git commit -m "Add course logic and shared progress marks"
```

---

### Task 2: Search index

**Files:**
- Create: `src/lib/search.ts`, `tests/unit/search.test.ts`, `src/pages/search.json.ts`

- [ ] **Step 1: Write the failing test `tests/unit/search.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { buildSearchIndex, searchLessons } from '@/lib/search';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';

const index = buildSearchIndex(lessons, modules);

describe('buildSearchIndex', () => {
  it('has one entry per lesson, in reading order, with module and step titles', () => {
    expect(index).toHaveLength(lessons.length);
    expect(index[0]).toMatchObject({
      n: 1,
      slug: lessons[0].slug,
      title: lessons[0].title,
      summary: lessons[0].summary,
      module: { number: '01' },
    });
    expect(index[0].steps).toEqual(lessons[0].scene.steps.map((s) => s.title));
  });
});

describe('searchLessons', () => {
  it('returns nothing for an empty or blank query', () => {
    expect(searchLessons(index, '')).toEqual([]);
    expect(searchLessons(index, '   ')).toEqual([]);
  });

  it('matches case-insensitively in titles, summaries, step titles and module titles', () => {
    const slugs = (q: string) => searchLessons(index, q).map((r) => r.entry.slug);
    expect(slugs('VACUUM')).toContain('vacuum-cleans-up');
    expect(slugs('toast')).toContain('toast');
  });

  it('ranks title matches first, then summary, then step, then module, each in reading order', () => {
    const results = searchLessons(index, 'index');
    const ranks = results.map((r) => ['title', 'summary', 'step', 'module'].indexOf(r.field));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    for (let i = 1; i < results.length; i++) {
      if (results[i].field === results[i - 1].field) expect(results[i].entry.n).toBeGreaterThan(results[i - 1].entry.n);
    }
  });

  it('says which step matched', () => {
    const r = searchLessons(index, index[0].steps[1].toLowerCase()).find((x) => x.entry.n === 1);
    expect(r).toMatchObject({ field: expect.stringMatching(/title|step/) });
    if (r?.field === 'step') expect(r.step).toBe(index[0].steps[1]);
  });

  it('returns nothing for a word no lesson uses', () => {
    expect(searchLessons(index, 'zzzz-no-such-word')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it and watch it fail.** Run `npm test -- tests/unit/search.test.ts`. It fails because the module cannot be resolved.

- [ ] **Step 3: Write `src/lib/search.ts`**

```ts
import type { Lesson, Module } from '@/lessons/types';

export interface SearchEntry {
  n: number;
  slug: string;
  title: string;
  summary: string;
  steps: string[];
  module: { number: string; title: string };
}
export type SearchField = 'title' | 'summary' | 'step' | 'module';
export interface SearchResult {
  entry: SearchEntry;
  field: SearchField;
  /** The matching step title, when field is 'step'. */
  step?: string;
}

const FIELDS: SearchField[] = ['title', 'summary', 'step', 'module'];

export function buildSearchIndex(lessons: Lesson[], modules: Module[]): SearchEntry[] {
  const byId = new Map(modules.map((m) => [m.id, m]));
  return lessons.map((l, i) => {
    const m = byId.get(l.module);
    return {
      n: i + 1,
      slug: l.slug,
      title: l.title,
      summary: l.summary,
      steps: l.scene.steps.map((s) => s.title),
      module: { number: m?.number ?? '', title: m?.title ?? '' },
    };
  });
}

/** Case-insensitive substring search. Each lesson appears once, under its best field; ties keep reading order. */
export function searchLessons(index: SearchEntry[], query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const has = (s: string) => s.toLowerCase().includes(q);
  const results: SearchResult[] = [];
  for (const entry of index) {
    if (has(entry.title)) results.push({ entry, field: 'title' });
    else if (has(entry.summary)) results.push({ entry, field: 'summary' });
    else {
      const step = entry.steps.find(has);
      if (step) results.push({ entry, field: 'step', step });
      else if (has(entry.module.title)) results.push({ entry, field: 'module' });
    }
  }
  return results.sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field) || a.entry.n - b.entry.n);
}
```

Run the test: 6 passed.

- [ ] **Step 4: Static endpoint `src/pages/search.json.ts`**

```ts
import type { APIRoute } from 'astro';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';
import { buildSearchIndex } from '@/lib/search';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(buildSearchIndex(lessons, modules)), {
    headers: { 'Content-Type': 'application/json' },
  });
```

Run `npm run build`, then `node -e "console.log(JSON.parse(require('fs').readFileSync('dist/search.json','utf8')).length)"`. It must print the lesson count, 47. Check the size with `ls -l dist/search.json`; it should be under 40 KB.

The sitemap integration lists pages only, so `/search.json` does not appear in it. Check `dist/sitemap-0.xml` to confirm.

- [ ] **Step 5: Verify and commit**

```bash
npm run verify
npm run format
git add src/lib/search.ts tests/unit/search.test.ts src/pages/search.json.ts
git commit -m "Add the lesson search index and ranking"
```

---

### Task 3: Search dialog in the header

**Files:**
- Create: `src/components/ui/SearchDialog.astro`, `tests/e2e/search.spec.ts`
- Modify: `src/components/ui/Icon.astro`, `src/components/layout/SiteHeader.astro`, `src/layouts/Base.astro`, `src/pages/404.astro`, `tests/e2e/a11y.spec.ts`

- [ ] **Step 1: Write the failing e2e test `tests/e2e/search.spec.ts`**

```ts
import { expect, test } from '@playwright/test';

const openButton = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Search lessons' });
const box = (page: import('@playwright/test').Page) => page.getByRole('combobox', { name: 'Search lessons' });

test('opens from the header, lists modules for an empty query, and closes with Esc back to the button', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await expect(page.getByRole('dialog', { name: 'Search lessons' })).toBeVisible();
  await expect(box(page)).toBeFocused();
  await expect(page.getByRole('option')).toHaveCount(9);
  await expect(page.getByRole('option').first()).toContainText('Module 01');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(openButton(page)).toBeFocused();
});

test('⌘K / Ctrl K opens it from anywhere', async ({ page }) => {
  await page.goto('/lessons/update-writes-new-row/');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(box(page)).toBeFocused();
});

test('typing filters, arrows move, Enter opens the lesson', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  // "cleans up" appears only in the title of "Who cleans up old rows" (checked when this plan was written).
  await box(page).fill('cleans up');
  const options = page.getByRole('option');
  await expect(options.first()).toContainText('Who cleans up old rows');
  await expect(box(page)).toHaveAttribute('aria-activedescendant', /.+/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/lessons\/vacuum-cleans-up\/$/);
});

test('a step-title match shows the step', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  // "unfrozen" appears only in a step title of xid-wraparound, not in any lesson title or summary.
  await box(page).fill('unfrozen');
  await expect(page.getByRole('option').first()).toContainText('Step: Each table tracks its oldest unfrozen row');
});

test('no match says so and links to the lessons page', async ({ page }) => {
  await page.goto('/');
  await openButton(page).click();
  await box(page).fill('zzzz-no-such-word');
  await expect(page.getByText('No lesson matches')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'All lessons' })).toHaveAttribute('href', '/lessons/');
});

test('the 404 page offers search', async ({ page }) => {
  await page.goto('/no-such-page/');
  await page.getByRole('main').getByRole('button', { name: 'Search lessons' }).click();
  await expect(box(page)).toBeFocused();
});
```

Run it and watch it fail: every test times out on the missing button.

The search terms in these tests ("cleans up", "unfrozen") were checked against the lesson data when this plan was written. If a lesson edit changes them, pick a term with the same property and update the comment.

- [ ] **Step 2: Icons.** In `src/components/ui/Icon.astro`, extend the union with `'search' | 'x' | 'copy' | 'list' | 'chevron-down'` and add these paths:

```ts
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  x: 'M6 6l12 12M18 6 6 18',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  'chevron-down': 'M6 9l6 6 6-6',
```

- [ ] **Step 3: Write `src/components/ui/SearchDialog.astro`**

The dialog markup is static. Results are rendered by the script from `/search.json`, which is fetched on the first open. The empty-query list (modules) is rendered at build time, so it works before the fetch completes.

```astro
---
/**
 * Site search. Mounted once in Base.astro. Any [data-search-open] button opens it; so does ⌘K / Ctrl K.
 * Combobox pattern: the input owns a listbox of options; arrows move aria-activedescendant; Enter opens.
 */
import Icon from './Icon.astro';
import { courseGroups } from '@/lib/course';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';

const groups = courseGroups(lessons, modules);
---

<dialog class="search" aria-label="Search lessons" data-search>
  <form method="dialog" class="search__bar">
    <Icon name="search" class="search__icon" />
    <input
      class="search__input"
      type="search"
      role="combobox"
      aria-label="Search lessons"
      aria-expanded="true"
      aria-controls="search-results"
      aria-autocomplete="list"
      autocomplete="off"
      spellcheck="false"
      placeholder="vacuum, B-tree, WAL…"
      data-search-input
    />
    <button class="icon-btn search__close" value="close" aria-label="Close search">
      <Icon name="x" />
    </button>
  </form>
  <ul class="search__results" id="search-results" role="listbox" aria-label="Results" data-search-results>
    {
      groups.map((g, i) => (
        <li role="option" id={`search-opt-m${i}`} aria-selected="false" data-href={`/lessons/#module-${g.number}`}>
          <a href={`/lessons/#module-${g.number}`} tabindex="-1">
            <span class="search__num">Module {g.number}</span>
            <span class="search__title">{g.title}</span>
            <span class="search__meta">{g.items.length} lessons</span>
          </a>
        </li>
      ))
    }
  </ul>
  <p class="search__empty" data-search-empty hidden>
    No lesson matches “<span data-search-q></span>”. <a class="link" href="/lessons/">All lessons</a>
  </p>
</dialog>

<script>
  import { searchLessons, type SearchEntry } from '@/lib/search';

  const dialog = document.querySelector<HTMLDialogElement>('[data-search]');
  const input = dialog?.querySelector<HTMLInputElement>('[data-search-input]');
  const list = dialog?.querySelector<HTMLUListElement>('[data-search-results]');
  const empty = dialog?.querySelector<HTMLElement>('[data-search-empty]');
  if (dialog && input && list && empty) {
    const moduleOptions = list.innerHTML;
    let index: SearchEntry[] | null = null;
    let opener: HTMLElement | null = null;
    let active = -1;

    const options = () => [...list.querySelectorAll<HTMLElement>('[role="option"]')];
    const setActive = (i: number) => {
      const opts = options();
      active = opts.length ? (i + opts.length) % opts.length : -1;
      opts.forEach((o, j) => o.setAttribute('aria-selected', String(j === active)));
      const cur = opts[active];
      if (cur) {
        input.setAttribute('aria-activedescendant', cur.id);
        cur.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    };
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const render = () => {
      const q = input.value;
      if (!q.trim()) {
        list.innerHTML = moduleOptions;
        empty.hidden = true;
        list.hidden = false;
        return setActive(0);
      }
      const results = index ? searchLessons(index, q) : [];
      list.innerHTML = results
        .map(
          ({ entry, field, step }, i) =>
            `<li role="option" id="search-opt-${i}" aria-selected="false" data-href="/lessons/${entry.slug}/">` +
            `<a href="/lessons/${entry.slug}/" tabindex="-1"><span class="search__num">${String(entry.n).padStart(2, '0')}</span>` +
            `<span class="search__title">${esc(entry.title)}</span>` +
            `<span class="search__meta">${field === 'step' && step ? `Step: ${esc(step)}` : `Module ${entry.module.number} · ${esc(entry.module.title)}`}</span></a></li>`,
        )
        .join('');
      list.hidden = results.length === 0;
      empty.hidden = results.length > 0;
      empty.querySelector('[data-search-q]')!.textContent = q;
      setActive(0);
    };
    const open = async (from: HTMLElement | null) => {
      opener = from;
      input.value = '';
      render();
      dialog.showModal();
      input.focus();
      if (!index) {
        try {
          index = await (await fetch('/search.json')).json();
        } catch {
          index = [];
        }
        if (input.value) render();
      }
    };

    document.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-search-open]');
      if (b) open(b);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !dialog.open) {
        e.preventDefault();
        open(document.activeElement instanceof HTMLElement ? document.activeElement : null);
      }
    });
    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') (e.preventDefault(), setActive(active + 1));
      else if (e.key === 'ArrowUp') (e.preventDefault(), setActive(active - 1));
      else if (e.key === 'Enter') {
        e.preventDefault();
        const href = options()[active]?.dataset.href;
        if (href) location.href = href;
      }
    });
    list.addEventListener('click', (e) => {
      const li = (e.target as Element).closest<HTMLElement>('[role="option"]');
      if (li?.dataset.href) location.href = li.dataset.href;
    });
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => opener?.focus());
  }
</script>

<style>
  .search {
    width: min(640px, calc(100vw - 2 * var(--gutter)));
    max-height: min(560px, calc(100dvh - 2 * var(--space-9)));
    margin: var(--space-11) auto auto;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-2);
    background: var(--surface);
    color: var(--text);
  }
  .search[open] {
    display: flex;
    flex-direction: column;
  }
  .search::backdrop {
    background: color-mix(in srgb, var(--bg) 70%, transparent);
  }
  .search__bar {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--line);
  }
  .search__bar :global(.search__icon) {
    width: 18px;
    height: 18px;
    color: var(--text-muted);
    flex: none;
  }
  .search__input {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    border: 0;
    background: none;
    color: var(--text);
    font: 400 var(--step-1) / 1.4 var(--font-sans);
  }
  .search__input:focus {
    outline: none;
  }
  .search__input::placeholder {
    color: var(--text-muted);
  }
  .search__results {
    list-style: none;
    margin: 0;
    padding: var(--space-2);
    overflow-y: auto;
  }
  .search__results :global([role='option'] a) {
    display: grid;
    grid-template-columns: 5ch 1fr;
    gap: 2px var(--space-3);
    align-items: baseline;
    min-height: 44px;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--r-1);
    color: var(--text);
    text-decoration: none;
  }
  .search__results :global([role='option'][aria-selected='true'] a),
  .search__results :global([role='option'] a:hover) {
    background: var(--surface-2);
  }
  .search__results :global([role='option'][aria-selected='true'] a) {
    box-shadow: inset 2px 0 0 var(--accent);
  }
  .search__results :global(.search__num) {
    grid-row: span 2;
    font: 500 var(--step--1) / 1.4 var(--font-mono);
    color: var(--text-muted);
  }
  .search__results :global(.search__title) {
    font-weight: 500;
  }
  .search__results :global(.search__meta) {
    font-size: var(--step--1);
    color: var(--text-muted);
  }
  .search__empty {
    padding: var(--space-6) var(--space-4);
    color: var(--text-2);
  }
  @media (prefers-reduced-motion: no-preference) {
    .search[open] {
      animation: search-in var(--t-med) var(--ease-out);
    }
    @keyframes search-in {
      from {
        opacity: 0;
        translate: 0 -8px;
      }
    }
  }
</style>
```

The Enter handler navigates with `location.href`. This keeps the option `<a>` elements usable for middle-click and for screen readers in browse mode.

- [ ] **Step 4: Mount it and add the header button**

- In `src/layouts/Base.astro`, import `SearchDialog` and render `<SearchDialog />` just before `</body>`.
- In `SiteHeader.astro`, add this inside `.site-nav` before `<ThemeToggle />`:

```astro
<button class="search-btn" type="button" data-search-open aria-label="Search lessons" aria-keyshortcuts="Meta+K Control+K">
  <Icon name="search" />
  <span class="search-btn__label">Search</span>
  <kbd class="search-btn__kbd">⌘K</kbd>
</button>
```

  Import `Icon` in SiteHeader. Style `.search-btn`:
  - `min-height: 44px; min-width: 44px;`
  - padding `0 var(--space-3)`;
  - border `1px solid var(--line-strong)`; radius `var(--r-2)`;
  - background `var(--bg-raise)`;
  - hover: `--surface-2` and the border at `--text-muted`, as `.icon-btn` does; press `translateY(1px)`;
  - icon 16px; label and kbd in the muted colour.

  At max-width 520px, hide `.search-btn__label` and `.search-btn__kbd`, so it becomes a 44px square.

  Show `Ctrl K` instead of `⌘K` on non-Mac platforms. In a small inline script after the button: `if (!/Mac|iPhone|iPad/.test(navigator.platform)) kbd.textContent = 'Ctrl K'`.

- In `src/pages/404.astro`, next to the "All lessons" button, add `<button class="btn btn--ghost" type="button" data-search-open aria-label="Search lessons"><Icon name="search" /> Search</button>`.

- [ ] **Step 5: Run the search tests**

Run `npx playwright test tests/e2e/search.spec.ts`. Expected: 24 passed (6 tests × 4 projects).

- [ ] **Step 6: Axe on the open dialog**

In `tests/e2e/a11y.spec.ts`, add:

```ts
test('no serious accessibility problems with search open', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Search lessons' }).click();
  await page.getByRole('combobox', { name: 'Search lessons' }).fill('wal');
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
});
```

- [ ] **Step 7: Check in the browser, then review and record**

Check at 1440 and 375, in both themes:
- the header fits on one line at 375 with "Continue lesson 47" (measure: no wrap, `scrollWidth` 375);
- the dialog is readable and the backdrop dims the page;
- results scroll inside the dialog;
- on mobile the dialog fits, with no horizontal scroll.

Then run the suite. Every page snapshot changes, because there is a new header button, and on 404 a new button. Confirm that only those changed, then record.

- [ ] **Step 8: Verify and commit**

```bash
npm run verify
npm run format
git add -A src tests
git commit -m "Add a search dialog (⌘K) to the header and the 404 page

Re-recorded: page snapshots in all projects (header search button)."
```

---

### Task 4: Home — continue card and module grid

**Files:**
- Create: `src/components/home/ContinueCard.astro`, `src/components/home/ModuleGrid.astro`, `tests/e2e/home.spec.ts`
- Modify: `src/pages/index.astro`, `src/layouts/Base.astro` (lesson-order JSON)

- [ ] **Step 1: Write the failing e2e test `tests/e2e/home.spec.ts`**

```ts
import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

test('no continue card without saved progress', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Continue reading' })).toBeHidden();
});

test('the continue card resumes the lesson in progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true }, wal: { step: 3, total: 8 } });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Continue reading' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Write the diary first');
  await expect(card).toContainText('Step 4 of 8');
  await expect(card.getByRole('link', { name: /Resume/ })).toHaveAttribute('href', '/lessons/wal/');
});

test('nine module cards link to their section, with progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto('/');
  const cards = page.getByRole('list', { name: 'Modules' }).getByRole('listitem');
  await expect(cards).toHaveCount(9);
  const first = cards.first();
  await expect(first.getByRole('link')).toHaveAttribute('href', '/lessons/#module-01');
  await expect(first).toContainText('1 of 6 done');
  await expect(first.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^[1-9]/);
});
```

`wal`'s title must be "Write the diary first". Check it in `src/lessons/wal.ts`; if it differs, use the real title. Run the test and watch the card tests fail.

- [ ] **Step 2: Give the client the lesson titles and step counts**

In `Base.astro`, change `order` to `lessons.map((l, i) => ({ slug: l.slug, n: i + 1, title: l.title, total: l.scene.steps.length }))`. `OrderEntry` in `src/lib/continue.ts` gains the optional fields `title?: string; total?: number`. Its tests still pass, because the extra fields are ignored.

- [ ] **Step 3: Write `src/components/home/ContinueCard.astro`**

```astro
---
/** Shown only when there is saved progress: the lesson pickContinue chooses, the step reached, and a resume link. */
import Icon from '@/components/ui/Icon.astro';
---

<section class="wrap continue" aria-label="Continue reading" data-continue-card hidden>
  <div class="continue__card">
    <p class="kicker">Continue reading</p>
    <p class="continue__title" data-cc-title></p>
    <p class="continue__meta" data-cc-meta></p>
    <a class="btn btn--primary" data-cc-link href="/lessons/">Resume <Icon name="arrow-right" /></a>
  </div>
</section>

<script>
  import { pickContinue, type OrderEntry } from '@/lib/continue';
  import { watchProgress } from '@/lib/progress';

  const card = document.querySelector<HTMLElement>('[data-continue-card]');
  const order: Required<OrderEntry>[] = JSON.parse(document.getElementById('lesson-order')?.textContent ?? '[]');
  if (card) {
    watchProgress((store) => {
      const target = pickContinue(order, store);
      card.hidden = !target;
      if (!target) return;
      const p = store[target.slug];
      card.querySelector('[data-cc-title]')!.textContent = `Lesson ${target.n}: ${target.title}`;
      card.querySelector('[data-cc-meta]')!.textContent = p ? `Step ${p.step + 1} of ${p.total}` : 'Not started';
      card.querySelector<HTMLAnchorElement>('[data-cc-link]')!.href = `/lessons/${target.slug}/`;
    });
  }
</script>
```

Styles:
- `.continue` has padding-block `var(--space-9) 0`.
- `.continue__card` is a grid with `gap: var(--space-2)` and `justify-items: start`; padding `var(--space-6)`; border `1px solid var(--line)`; radius `var(--r-2)`; background `var(--bg-raise)`.
- At ≥ 760px, lay it out in two columns: text on the left, the button on the right, aligned to the centre.
- `.continue__title` uses `var(--step-1)` at weight 600; `.continue__meta` uses the mono font and `--text-muted`.
- `[hidden]` must win, so add `.continue[hidden] { display: none; }`.

- [ ] **Step 4: Write `src/components/home/ModuleGrid.astro`**

```astro
---
/** The nine modules, each linking to its section on the lessons page, with a progress bar from saved progress. */
import { courseGroups } from '@/lib/course';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';

const groups = courseGroups(lessons, modules);
---

<section class="wrap modules" aria-labelledby="modules-title">
  <h2 id="modules-title">The course</h2>
  <ul class="modules__grid" aria-label="Modules">
    {
      groups.map((g) => (
        <li class="mcard">
          <a class="mcard__link" href={`/lessons/#module-${g.number}`}>
            <span class="mcard__num">Module {g.number}</span>
            <span class="mcard__title">{g.title}</span>
            <span class="mcard__blurb">{g.blurb}</span>
            <span class="mcard__foot">
              <span data-mcard-count={JSON.stringify(g.items.map((i) => i.lesson.slug))}>{g.items.length} lessons</span>
              <span
                class="mcard__bar"
                role="progressbar"
                aria-label={`Module ${g.number} progress`}
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow="0"
              >
                <span />
              </span>
            </span>
          </a>
        </li>
      ))
    }
  </ul>
</section>

<script>
  import { moduleProgress } from '@/lib/course';
  import { watchProgress } from '@/lib/progress';

  const cards = [...document.querySelectorAll<HTMLElement>('[data-mcard-count]')];
  watchProgress((store) => {
    for (const c of cards) {
      const slugs: string[] = JSON.parse(c.dataset.mcardCount ?? '[]');
      const m = moduleProgress(slugs, store);
      c.textContent = m.done || m.started ? `${m.done} of ${m.total} done` : `${m.total} lessons`;
      const bar = c.parentElement?.querySelector<HTMLElement>('[role="progressbar"]');
      if (bar) {
        const pct = Math.round(m.fraction * 100);
        bar.setAttribute('aria-valuenow', String(pct));
        bar.style.setProperty('--pct', `${pct}%`);
      }
    }
  });
</script>
```

Styles:
- `.modules`: padding-block `var(--space-11) 0`.
- `.modules__grid`: no list style; grid `repeat(3, minmax(0, 1fr))` with `gap: var(--space-4)`. Two columns at ≤ 1023px, one column at ≤ 640px.
- `.mcard__link`: a grid with `gap: var(--space-2)` and full height; padding `var(--space-6)`; border `1px solid var(--line)`; radius `var(--r-2)`; background `var(--bg-raise)`; text colour; no underline.
  - Hover: border at `--line-strong`, background at `--surface`, `translateY(-1px)`.
  - Press: `translateY(1px)`.
  - Transition with `--t-fast` / `--t-med`.
- Mono at `--step--1` for `.mcard__num` (accent colour) and for the count.
- `.mcard__title`: `var(--step-1)`, weight 600.
- `.mcard__blurb`: `--text-2`, at `0.9375rem`.
- `.mcard__foot`: pushed to the bottom (`align-self: end`), with the count and the bar side by side.
- `.mcard__bar`: 64px × 4px; background `--line`; radius 2px; overflow hidden. Its inner `span` is `width: var(--pct, 0%)` with background `--accent`.

- [ ] **Step 5: Restructure `src/pages/index.astro`**

The order is:
1. hero (unchanged);
2. `<ContinueCard />`;
3. `<ModuleGrid />`;
4. the "How a lesson is built" section (unchanged, keeping `id="how"`).

Remove the "All 47 lessons in 9 modules" link from the how section, because the module grid replaces it. Remove the `moduleCount` and unused imports.

- [ ] **Step 6: Run the tests and check in the browser**

Run `npx playwright test tests/e2e/home.spec.ts`. Expected: 12 passed.

In the browser at 1440 and 375, in both themes, with and without seeded progress, check:
- the grid has 3, 2 and 1 columns at 1440, at 1023 and at 640;
- the cards are equal height per row;
- the bars are visible in both themes;
- the continue card is hidden on a fresh visit.

- [ ] **Step 7: Review and record, verify, commit**

The home snapshots change, because the module grid is added and the "All lessons" link is gone; the continue card is hidden without progress. Confirm that and record.

```bash
npm run verify
npm run format
git add -A src tests
git commit -m "Home: continue card and module grid with progress

Re-recorded: home snapshots in all projects."
```

---

### Task 5: Lessons page — jump bar and status filter

**Files:**
- Create: `src/components/course/JumpBar.astro`, `src/components/course/StatusFilter.astro`, `tests/e2e/lessons-page.spec.ts`
- Modify: `src/pages/lessons/index.astro`

- [ ] **Step 1: Write the failing e2e test `tests/e2e/lessons-page.spec.ts`**

```ts
import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

const seeded = {
  'table-pages': { step: 7, total: 8, done: true },
  'update-writes-new-row': { step: 2, total: 8 },
};

test('filter chips show counts and filter the list', async ({ page }) => {
  await seedProgress(page, seeded);
  await page.goto('/lessons/');
  const chips = page.getByRole('group', { name: 'Show lessons' });
  await expect(chips.getByRole('button', { name: /All 47/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.getByRole('button', { name: /In progress 1/ })).toBeVisible();
  await expect(chips.getByRole('button', { name: /Done 1/ })).toBeVisible();
  await expect(chips.getByRole('button', { name: /Not started 45/ })).toBeVisible();

  await chips.getByRole('button', { name: /Done/ }).click();
  await expect(page.locator('[data-progress-item]:visible')).toHaveCount(1);
  await expect(page.locator('#module-02')).toBeHidden();
  await expect(page.locator('#module-01')).toBeVisible();
});

test('a filter with no lessons says so and offers Show all', async ({ page }) => {
  await page.goto('/lessons/');
  await page.getByRole('group', { name: 'Show lessons' }).getByRole('button', { name: /Done 0/ }).click();
  await expect(page.getByText('No lessons here yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.locator('[data-progress-item]:visible')).toHaveCount(47);
});

test('the jump bar links every module and marks the one in view', async ({ page }) => {
  await page.goto('/lessons/');
  const bar = page.getByRole('navigation', { name: 'Modules' });
  await expect(bar.getByRole('link')).toHaveCount(9);
  await bar.getByRole('link', { name: '05' }).click();
  await expect(page).toHaveURL(/#module-05$/);
  await expect(bar.getByRole('link', { name: '05' })).toHaveAttribute('aria-current', 'location');
});

test('the jump bar scrolls inside itself, never the page', async ({ page }) => {
  await page.goto('/lessons/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
});
```

Run it and watch it fail.

- [ ] **Step 2: Write `src/components/course/JumpBar.astro`**

```astro
---
import type { CourseGroup } from '@/lib/course';
interface Props {
  groups: CourseGroup[];
}
const { groups } = Astro.props;
---

<nav class="jump" aria-label="Modules" data-jump>
  <ol class="jump__list">
    {
      groups.map((g) => (
        <li>
          <a class="jump__link" href={`#module-${g.number}`} title={g.title} data-jump-to={`module-${g.number}`}>
            {g.number}
          </a>
        </li>
      ))
    }
  </ol>
</nav>

<script>
  // Marks the module whose section is nearest the top of the viewport (under the sticky header and bar).
  const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-jump-to]')];
  const sections = links.map((a) => document.getElementById(a.dataset.jumpTo ?? '')).filter(Boolean) as HTMLElement[];
  const mark = (id: string) => {
    for (const a of links) {
      const on = a.dataset.jumpTo === id;
      if (on) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
      if (on) a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) mark(visible[0].target.id);
    },
    { rootMargin: '-120px 0px -60% 0px' },
  );
  sections.forEach((s) => io.observe(s));
  links.forEach((a) => a.addEventListener('click', () => mark(a.dataset.jumpTo ?? '')));
</script>
```

Styles:
- `.jump` is `position: sticky; top: var(--header-h); z-index: 40` with background `color-mix(in srgb, var(--bg) 92%, transparent)` and a bottom border `--line`.
- `.jump__list` is flex with `gap: var(--space-1)`; padding `var(--space-2) var(--gutter)`; `overflow-x: auto`; `scrollbar-width: none`; no margin; no list style.
- `.jump__link`: mono, `min-width: 44px; min-height: 44px`; centred with `display: inline-grid; place-items: center`; radius `var(--r-1)`; colour `--text-muted`.
  - Hover: colour `--text`, background `--surface-2`.
  - `[aria-current]`: colour `--accent-ink`, background `--accent`.

The module sections use `scroll-margin-top: calc(var(--header-h) + 16px)`. Raise it to `calc(var(--header-h) + 64px)` so a section starts below the bar. This is an exempt `calc()` with `--header-h`.

- [ ] **Step 3: Write `src/components/course/StatusFilter.astro`**

```astro
---
/** All · In progress · Done · Not started, with counts. Filters [data-progress-item] rows by their data-status. */
---

<div class="filter" role="group" aria-label="Show lessons" data-filter>
  <button type="button" class="chip" data-filter-value="all" aria-pressed="true">All <span data-count="all"></span></button>
  <button type="button" class="chip" data-filter-value="started" aria-pressed="false">In progress <span data-count="started"></span></button>
  <button type="button" class="chip" data-filter-value="done" aria-pressed="false">Done <span data-count="done"></span></button>
  <button type="button" class="chip" data-filter-value="new" aria-pressed="false">Not started <span data-count="new"></span></button>
</div>
<p class="filter__empty" data-filter-empty hidden>
  No lessons here yet. <button type="button" class="filter__all" data-filter-reset>Show all</button>
</p>

<script>
  import { lessonStatus, statusCounts } from '@/lib/course';
  import { watchProgress, type ProgressStore } from '@/lib/progress';

  const root = document.querySelector<HTMLElement>('[data-filter]');
  const empty = document.querySelector<HTMLElement>('[data-filter-empty]');
  const rows = [...document.querySelectorAll<HTMLElement>('[data-progress-item]')];
  const modules = [...document.querySelectorAll<HTMLElement>('[data-module]')];
  let value = 'all';
  let store: ProgressStore = {};

  const apply = () => {
    const counts = statusCounts(rows.map((r) => r.dataset.progressItem ?? ''), store);
    root?.querySelectorAll<HTMLElement>('[data-count]').forEach((c) => (c.textContent = String(counts[c.dataset.count as keyof typeof counts])));
    root?.querySelectorAll<HTMLButtonElement>('[data-filter-value]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filterValue === value)));
    for (const r of rows) {
      const li = r.closest('li');
      if (li) li.hidden = value !== 'all' && lessonStatus(store[r.dataset.progressItem ?? '']) !== value;
    }
    for (const m of modules) m.hidden = ![...m.querySelectorAll('li')].some((li) => !li.hidden);
    if (empty) empty.hidden = value === 'all' || counts[value as keyof typeof counts] > 0;
  };
  root?.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-filter-value]');
    if (b) {
      value = b.dataset.filterValue ?? 'all';
      apply();
    }
  });
  document.querySelector('[data-filter-reset]')?.addEventListener('click', () => {
    value = 'all';
    apply();
  });
  watchProgress((s) => {
    store = s;
    apply();
  });
</script>
```

Each button's accessible name is its text plus its count ("Done 1"), which is what the tests match.

Styles:
- `.filter` is flex-wrap with `gap: var(--space-2)`.
- `.chip`:
  - `min-height: 44px`; padding `0 var(--space-4)`;
  - border `1px solid var(--line-strong)`; radius `99px`;
  - background `var(--bg-raise)`; colour `--text-2`; font `500 0.875rem var(--font-sans)`;
  - its `span` is mono and `--text-muted`.
  - Hover: border at `--text-muted`, colour `--text`. Press: `translateY(1px)`.
  - `[aria-pressed='true']`: background `--accent`, colour `--accent-ink`, border `--accent`, and the inner span `currentColor`.
- `.filter__all` looks like the existing reset button: underline, 44px.
- `[hidden]` rules must win, so add `.filter__empty[hidden] { display: none }`.
- Hidden `li` rows already use the attribute. Add `.lessons__list li[hidden], .module[hidden] { display: none; }` to the page styles, because `.module` sets `display: grid`.

- [ ] **Step 4: Put them on the page**

In `src/pages/lessons/index.astro`:
- After the page header, render `<JumpBar groups={groups} />`.
- Inside the lessons section, above the first module, render `<StatusFilter />`.
- Add `data-module` to each `.module` div.
- Keep `mountProgressMarks()` from Task 1.

- [ ] **Step 5: Run the tests and check in the browser**

Run `npx playwright test tests/e2e/lessons-page.spec.ts`. Expected: 16 passed.

In the browser at 1440 and 375, in both themes:
- the jump bar sticks under the header and scrolls sideways inside itself at 375;
- the current module follows the scroll;
- the chips wrap neatly at 375;
- the empty state reads well.

- [ ] **Step 6: Review and record, verify, commit**

The lessons-page snapshots change: the jump bar and the chips are new. Record them.

```bash
npm run verify
npm run format
git add -A src tests
git commit -m "Lessons page: sticky module jump bar and status filter

Re-recorded: lessons snapshots in all projects."
```

---

### Task 6: Lesson page header and the course drawer

**Files:**
- Create: `src/components/course/CourseOutline.astro`, `src/components/lesson/CourseDrawer.astro`, `tests/e2e/drawer.spec.ts`
- Modify: `src/components/lesson/LessonHeader.astro`, `src/pages/lessons/[slug].astro`, `src/lib/iso/player.ts`, `tests/e2e/a11y.spec.ts`

- [ ] **Step 1: Write the failing e2e test `tests/e2e/drawer.spec.ts`**

```ts
import { expect, test } from '@playwright/test';
import { seedProgress } from './fixtures';

const lesson = '/lessons/update-writes-new-row/';

test('the Course button opens the outline with this lesson marked; Esc returns focus', async ({ page }) => {
  await page.goto(lesson);
  const button = page.getByRole('button', { name: 'Course', exact: true });
  await button.click();
  const drawer = page.getByRole('dialog', { name: 'Course' });
  await expect(drawer).toBeVisible();
  const current = drawer.locator('a[aria-current="page"]');
  await expect(current).toHaveAttribute('href', lesson);
  await expect(current).toBeInViewport();
  await expect(drawer.getByRole('link')).toHaveCount(47);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(button).toBeFocused();
});

test('clicking the backdrop closes it', async ({ page }) => {
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  const box = await page.getByRole('dialog', { name: 'Course' }).boundingBox();
  await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) + 10, 300);
  await expect(page.getByRole('dialog', { name: 'Course' })).toBeHidden();
});

test('the outline shows saved progress', async ({ page }) => {
  await seedProgress(page, { 'table-pages': { step: 7, total: 8, done: true } });
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  await expect(page.getByRole('dialog').locator('[data-progress-item="table-pages"]')).toHaveAttribute('data-status', 'done');
});

test('arrow keys do not step the lesson while the drawer is open', async ({ page }) => {
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Course', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-step-index]').first()).toHaveText('Step 1 of 8');
});

test('prerequisites sit in a disclosure; ones that are lessons link to them', async ({ page }) => {
  await page.goto(lesson);
  const pre = page.locator('details.prereq');
  await expect(pre).not.toHaveAttribute('open', '');
  await pre.locator('summary').click();
  await expect(pre.getByRole('link', { name: 'What a table really is' })).toHaveAttribute('href', '/lessons/table-pages/');
  await expect(pre.getByText('BEGIN, COMMIT and ROLLBACK')).toBeVisible();
});

test('the meta line reads minutes and versions on one line', async ({ page }) => {
  await page.goto(lesson);
  await expect(page.locator('.meta-line')).toContainText('10 min');
  await expect(page.locator('.meta-line')).toContainText('PostgreSQL 13 to 18');
});
```

Run it and watch it fail.

- [ ] **Step 2: Write `src/components/course/CourseOutline.astro`**

```astro
---
/** Every module and lesson, compact, for the course drawer. Progress marks come from mountProgressMarks. */
import Icon from '@/components/ui/Icon.astro';
import { courseGroups } from '@/lib/course';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';

interface Props {
  current?: string;
}
const { current } = Astro.props;
const groups = courseGroups(lessons, modules);
---

<div class="outline">
  {
    groups.map((g) => (
      <section class="outline__module" aria-labelledby={`outline-${g.number}`}>
        <h3 id={`outline-${g.number}`} class="outline__head">
          <span>Module {g.number}</span> {g.title}
          <span class="outline__done" data-module-done={JSON.stringify(g.items.map((i) => i.lesson.slug))} hidden />
        </h3>
        <ul>
          {g.items.map(({ lesson, n }) => (
            <li>
              <a
                class="outline__item"
                href={`/lessons/${lesson.slug}/`}
                aria-current={lesson.slug === current ? 'page' : undefined}
                data-progress-item={lesson.slug}
              >
                <span class="outline__n">{String(n).padStart(2, '0')}</span>
                <Icon name="check" class="outline__check" />
                <span class="outline__title">{lesson.title}</span>
                <span class="outline__label" data-progress-label data-default="" />
              </a>
            </li>
          ))}
        </ul>
      </section>
    ))
  }
</div>
```

Styles:
- Compact rows: `min-height: 44px`, padding `var(--space-2) var(--space-3)`, grid `3ch 1fr auto`, radius `--r-1`.
- Hover: background `--surface-2`.
- `[aria-current='page']`: background `--surface-2` with an inset 2px `--accent` left shadow, and a weight-600 title.
- `[data-status='done']`: show the check (`--accent`) instead of the number.
- `[data-status='started']`: the label in mono `--warn`.
- `.outline__head`: mono and `--text-muted`.

- [ ] **Step 3: Write `src/components/lesson/CourseDrawer.astro`**

```astro
---
import Icon from '@/components/ui/Icon.astro';
import CourseOutline from '@/components/course/CourseOutline.astro';

interface Props {
  current: string;
}
const { current } = Astro.props;
---

<dialog class="drawer" aria-label="Course" data-drawer>
  <div class="drawer__panel">
    <div class="drawer__head">
      <p class="kicker">Course</p>
      <form method="dialog"><button class="icon-btn" aria-label="Close course outline"><Icon name="x" /></button></form>
    </div>
    <div class="drawer__body" data-drawer-body>
      <CourseOutline current={current} />
    </div>
  </div>
</dialog>

<script>
  import { mountProgressMarks } from '@/lib/progress-ui';

  const drawer = document.querySelector<HTMLDialogElement>('[data-drawer]');
  if (drawer) {
    mountProgressMarks(drawer);
    let opener: HTMLElement | null = null;
    document.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-drawer-open]');
      if (!b) return;
      opener = b;
      drawer.showModal();
      drawer.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'center' });
    });
    drawer.addEventListener('click', (e) => {
      if (e.target === drawer) drawer.close();
    });
    drawer.addEventListener('close', () => opener?.focus());
  }
</script>

<style>
  .drawer {
    position: fixed;
    inset: 0 auto 0 0;
    width: min(400px, 92vw);
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    border-right: 1px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
  }
  .drawer::backdrop {
    background: color-mix(in srgb, var(--bg) 70%, transparent);
  }
  .drawer__panel {
    display: grid;
    grid-template-rows: auto 1fr;
    height: 100%;
  }
  .drawer__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-6);
    border-bottom: 1px solid var(--line);
  }
  .drawer__body {
    overflow-y: auto;
    padding: var(--space-4) var(--space-4) calc(var(--space-6) + env(safe-area-inset-bottom));
    overscroll-behavior: contain;
  }
  @media (prefers-reduced-motion: no-preference) {
    .drawer[open] {
      animation: drawer-in var(--t-med) var(--ease-out);
    }
    @keyframes drawer-in {
      from {
        translate: -24px 0;
        opacity: 0;
      }
    }
  }
</style>
```

- [ ] **Step 4: Rework `src/components/lesson/LessonHeader.astro`**

The new header is, in order:
- **Row 1:** the breadcrumbs nav and, at the end of the row, a ghost button `<button class="btn btn--ghost crumbs__course" type="button" data-drawer-open><Icon name="list" /> Course</button>`.
  - The breadcrumb reads `Lessons / Module 01 / Lesson 2`, with the module number only. The module title moves into the drawer and the jump bar.
- **`h1` title**, then the summary lede (kept, as decided above).
- **Meta line:** `<p class="meta-line">{lesson.minutes} min · {lesson.versions}<span class="meta-line__done" data-lesson-done={lesson.slug} hidden> · <Icon name="check" /> Completed</span></p>`, in mono at `--step--1` and `--text-muted`, with the completed part in `--accent`.
- **Prerequisite disclosure:**

```astro
{
  lesson.prerequisites.length > 0 && (
    <details class="prereq">
      <summary>
        You should know <span class="prereq__count">{lesson.prerequisites.length}</span>
        <Icon name="chevron-down" class="prereq__chev" />
      </summary>
      <ul>
        {lesson.prerequisites.map((p) => {
          const target = byTitle.get(p);
          return <li>{target ? <a class="link" href={`/lessons/${target.slug}/`}>{p}</a> : p}</li>;
        })}
      </ul>
    </details>
  )
}
```

  with `const byTitle = new Map(lessons.map((l) => [l.title, l]));` in the frontmatter (import `lessons`).

- Keep the existing "Completed" badge script; it now drives `.meta-line__done`. Remove the old `<dl class="meta">` and its styles.
- The `summary` is 44px high, shows a pointer cursor and has a visible focus ring. The chevron rotates 180° when open; under reduced motion it does so without a transition.

- [ ] **Step 5: Mount the drawer and guard the player's keys**

- In `src/pages/lessons/[slug].astro`, render `<CourseDrawer current={lesson.slug} />` after `<LessonEnd … />`.
- In `src/lib/iso/player.ts`, in the `keydown` handler right after the input check, add:

```ts
      if (document.querySelector('dialog[open]')) return;
```

- [ ] **Step 6: Axe on the open drawer**

Add to `tests/e2e/a11y.spec.ts` a test like the search one: open the Course drawer on `/lessons/update-writes-new-row/`, run axe, and expect no serious or critical violations.

- [ ] **Step 7: Run the tests and check in the browser**

Run `npx playwright test tests/e2e/drawer.spec.ts tests/e2e/a11y.spec.ts`; all must pass.

In the browser at 1440 and 375, in both themes:
- the drawer is 400px wide on desktop and 92vw on mobile;
- the current lesson is visible on open;
- the outline scrolls inside the drawer without scrolling the page behind it;
- the header row fits at 375, with the Course button next to the crumbs and wrapping below them if needed, never overflowing;
- the disclosure opens and closes with the keyboard.

- [ ] **Step 8: Review and record, verify, commit**

The lesson snapshots change: the header layout is new. Record them.

```bash
npm run verify
npm run format
git add -A src tests
git commit -m "Lesson page: compact header, prerequisite links, course drawer

Re-recorded: lesson snapshots in all projects."
```

---

### Task 7: The player — copy SQL, pinned mobile controls, folded steps, previous and next lessons

**Files:**
- Create: `tests/e2e/lesson-page.spec.ts`
- Modify: `src/components/lesson/SqlBlock.astro`, `src/components/lesson/StepList.astro`, `src/components/lesson/LessonPlayer.astro`, `src/components/lesson/LessonEnd.astro`, `src/pages/lessons/[slug].astro`, `src/lib/iso/player.ts`

- [ ] **Step 1: Write the failing e2e test `tests/e2e/lesson-page.spec.ts`**

```ts
import { expect, test } from '@playwright/test';

const lesson = '/lessons/update-writes-new-row/';

test('the copy button copies the current step SQL', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(lesson);
  await page.getByRole('button', { name: 'Copy SQL' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe('SELECT ctid, xmin, xmax, * FROM accounts;');
});

test('previous and next lessons are linked at the end', async ({ page }) => {
  await page.goto(lesson);
  const nav = page.getByRole('navigation', { name: 'More lessons' });
  await expect(nav.getByRole('link', { name: /Previous.*What a table really is/ })).toHaveAttribute('href', '/lessons/table-pages/');
  await expect(nav.getByRole('link', { name: /Next.*Who cleans up old rows/ })).toHaveAttribute('href', '/lessons/vacuum-cleans-up/');
});

test('desktop: the step list is open', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'));
  await page.goto(lesson);
  await expect(page.locator('details.steps-fold')).toHaveAttribute('open', '');
  await expect(page.getByRole('button', { name: /Writers get a transaction number/ })).toBeVisible();
});

test('mobile: the step list is folded and the controls stay pinned while reading', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'));
  await page.goto(lesson);
  await expect(page.locator('details.steps-fold')).not.toHaveAttribute('open', '');
  // Scroll to the step text: the controls are still on screen, at the bottom.
  await page.locator('[data-step-title]').scrollIntoViewIfNeeded();
  const next = page.getByRole('button', { name: /Next step/ });
  await expect(next).toBeInViewport();
  const box = await next.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(812 - 90);
  // The stage comes before the step text.
  const stageTop = (await page.locator('.stage-card').boundingBox())?.y ?? 0;
  const textTop = (await page.locator('[data-step-title]').boundingBox())?.y ?? 0;
  expect(stageTop).toBeLessThan(textTop);
});
```

Before running, check the expected SQL text against `src/lessons/update-writes-new-row.ts` step 1. Run the test and watch it fail.

- [ ] **Step 2: Copy button in `src/components/lesson/SqlBlock.astro`**

Change the bar to:

```astro
<div class="sql__bar">
  <span>psql</span>
  <button type="button" class="sql__copy" data-sql-copy aria-label="Copy SQL"><Icon name="copy" /> <span>Copy</span></button>
  <span class="sr-only" role="status" data-sql-status></span>
</div>
```

and add a script (it needs no imports). Import `Icon` from `@/components/ui/Icon.astro` in the frontmatter.

```astro
<script>
  document.querySelectorAll<HTMLButtonElement>('[data-sql-copy]').forEach((button) => {
    const wrap = button.closest('[data-step-sql-wrap]');
    const status = wrap?.querySelector<HTMLElement>('[data-sql-status]');
    const label = button.querySelector('span');
    button.addEventListener('click', async () => {
      const code = wrap?.querySelector('[data-step-sql]')?.textContent ?? '';
      let ok = true;
      try {
        await navigator.clipboard.writeText(code);
      } catch {
        ok = false;
      }
      if (status) status.textContent = ok ? 'Copied' : 'Copy failed: select the SQL and copy it';
      if (label) label.textContent = ok ? 'Copied' : 'Copy';
      setTimeout(() => {
        if (label) label.textContent = 'Copy';
        if (status) status.textContent = '';
      }, 2000);
    });
  });
</script>
```

Styles:
- `.sql__bar` becomes flex with `justify-content: space-between`.
- `.sql__copy`:
  - `min-height: 32px` inside the bar, extended to a 44px hit area with an `::after` inset of −6px;
  - padding `0 var(--space-2)`; border `1px solid var(--line)`; radius `--r-1`;
  - background none; colour `--text-2`; mono `0.6875rem`, uppercase;
  - hover: colour `--text`, border `--line-strong`; press: `translateY(1px)`.
- The `role="status"` element is visually hidden, so the test's `getByRole('status')` matches the `.sr-only` element. `toBeVisible` on an sr-only element is true, because it has a size of 1px.

- [ ] **Step 3: Fold the step list in `src/components/lesson/StepList.astro`**

Wrap the `<ol>` in:

```astro
<details class="steps-fold" data-steps-fold>
  <summary class="steps-fold__summary">All {steps.length} steps <Icon name="chevron-down" class="steps-fold__chev" /></summary>
  <ol class="steps" aria-label="All steps">…unchanged…</ol>
</details>
```

In `src/lib/iso/player.ts`, after `root.classList.add('is-ready')`, add:

```ts
  // The step list is folded on narrow screens and always open on wide ones.
  const fold = root.querySelector<HTMLDetailsElement>('[data-steps-fold]');
  if (fold) {
    const wide = matchMedia('(min-width: 1024px)');
    const sync = () => (fold.open = wide.matches);
    sync();
    wide.addEventListener('change', sync);
  }
```

In CSS, hide `.steps-fold__summary` at ≥ 1024px. Below that, it is a 44px row with the chevron.

The `.player :global(.steps)` order rule in LessonPlayer becomes `.player :global(.steps-fold)`.

- [ ] **Step 4: Mobile order and pinned controls in `LessonPlayer.astro`**

In the `@media (max-width: 1023px)` block, set the order and pin the controls:

```css
    .stage-card { order: 1; }
    .narrative { order: 2; min-height: 0; }
    .player :global(.inspector) { order: 3; }
    .player :global(.steps-fold) { order: 4; }
    .controls {
      order: 5;
      position: sticky;
      bottom: 0;
      z-index: 10;
      margin-inline: calc(-1 * var(--gutter));
      padding: var(--space-3) var(--gutter) calc(var(--space-3) + env(safe-area-inset-bottom));
      background: color-mix(in srgb, var(--bg) 94%, transparent);
      border-top: 1px solid var(--line);
    }
```

The controls come last in the flow, so `position: sticky; bottom: 0` keeps them on the bottom edge of the viewport while any part of the player is on screen. When the player scrolls away, they leave with it.

Check that the 44px targets hold, and that the progress bar (part of `.controls`) still spans the row.

- [ ] **Step 5: Previous and next lessons in `LessonEnd.astro`**

Add a `prev?: Lesson` prop and pass `lessons[pos - 1]` from `[slug].astro`. Replace the `.next` card with:

```astro
<nav class="wrap pager" aria-label="More lessons">
  {
    prev ? (
      <a class="pager__link pager__link--prev" href={`/lessons/${prev.slug}/`}>
        <span class="pager__dir"><Icon name="prev" /> Previous</span>
        <span class="pager__title">{prev.title}</span>
      </a>
    ) : (
      <span />
    )
  }
  {
    nextUp && (
      <a class="pager__link pager__link--next" href={`/lessons/${nextUp.slug}/`}>
        <span class="pager__dir">Next <Icon name="next" /></span>
        <span class="pager__title">{nextUp.title}</span>
      </a>
    )
  }
</nav>
```

The link names read "Previous What a table really is" and "Next Who cleans up old rows", which is what the test matches.

Styles:
- `.pager` is a grid with two equal columns, `gap: var(--space-4)` and padding-top `var(--space-10)`; one column at ≤ 640px.
- `.pager__link` is a card: padding `var(--space-6)`, border `--line`, radius `--r-2`, background `--bg-raise`. Hover: border `--line-strong`, `translateY(-1px)`. Press: `translateY(1px)`.
- `.pager__link--next` is right-aligned on desktop.
- `.pager__dir` is mono and `--text-muted`; `.pager__title` is `--step-1` at weight 600.

"Read the source" keeps its section, now full width.

- [ ] **Step 6: Run the tests and check in the browser**

Run `npx playwright test tests/e2e/lesson-page.spec.ts`. All must pass on every project; the desktop and mobile cases skip each other.

In the browser at 375 and 1440, in both themes, on `update-writes-new-row` and `toast`:
- on mobile, the controls stay pinned while you read the stage, the text, the inspector and the steps;
- they leave with the player, and never cover the "What to keep" section;
- the copy button works;
- the pager reads well;
- at 1440 nothing changed in the player apart from the copy button and the summary-less step list.

- [ ] **Step 7: Review and record, verify, commit**

The lesson snapshots change: the copy button, the step-list fold, the mobile order and pinned bar, and the pager. Record them. Stage snapshots must not change; if one does, find out why.

```bash
npm run verify
npm run format
git add -A src tests
git commit -m "Player: copy SQL, pinned mobile controls, folded step list, previous/next lessons

Re-recorded: lesson snapshots in all projects."
```

---

### Task 8: Docs, final pass

**Files:**
- Modify: `CLAUDE.md`, `README.md`, `.claude/skills/new-lesson/SKILL.md`, `docs/superpowers/specs/2026-12-15-redesign-design.md`

- [ ] **Step 1: CLAUDE.md**

- **Layout:** add the new files (`lib/course.ts`, `lib/search.ts`, `lib/progress-ui.ts`, `pages/search.json.ts`, and the new components) with one line each.
- **Pages:** describe the home page (hero, continue card, module grid, how it works), the lessons page (jump bar, filter, rows), and the lesson page (header with the Course drawer, player, end with pager).
- Add a rule: "Dialogs use native `<dialog>` with `showModal()`: Esc closes, focus returns to the opener; the player ignores arrow keys while one is open."
- Add a rule: "Progress marks in the DOM go through `mountProgressMarks` (`data-progress-item`, `data-progress-label`, `data-module-done`)."

- [ ] **Step 2: README and the new-lesson skill**

- README: one line on search and the course drawer.
- Skill: new lessons appear in search, the drawer and the module grid automatically. A lesson's `prerequisites` entries link to other lessons when the text equals their title exactly, so write them that way where possible.

- [ ] **Step 3: Spec**

Add a "Done 2026-12-…" line to the Phase 3 section, listing the decisions in this plan's header.

- [ ] **Step 4: Final pass**

Run `npm run verify`. Then, at 1440 and 375, in both themes, with and without saved progress, walk the whole site with the keyboard only:
- the header search (⌘K): type, arrow, Enter;
- home: the continue card and the module cards;
- the lessons page: the jump bar and the filter;
- a lesson: the Course drawer (Esc), the prerequisites, stepping with arrows, copy, the pager;
- `/nope`: search.

Confirm:
- visible focus everywhere;
- no horizontal scroll at 375;
- the pinned controls never cover content you need;
- nothing animates under reduced motion except state changes on the stage.

Save PNGs and look at them.

- [ ] **Step 5: Commit**

```bash
npm run format
git add CLAUDE.md README.md .claude/skills/new-lesson/SKILL.md docs/superpowers/specs/2026-12-15-redesign-design.md
git commit -m "Document search, the course drawer and the new page flows"
```
