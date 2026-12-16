# Progress map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An isometric map on `/courses/` with one block per module (41), coloured by course and as tall as the share
of its lessons the reader has finished; from 640px each block is a link to its module.

**Architecture:** `src/lib/map.ts` is pure: it turns a compact list of courses and modules (built at build time, so
the browser never loads lesson data) plus the progress store into a `Scene`. `CourseMap.astro` embeds that list as
JSON and draws it with the existing `IsoStage`; `src/lib/map-ui.ts` mounts it, fixes the viewBox to the
"everything finished" frame so the map never jumps, makes blocks links with the stage's pick mode (new `role: 'link'`
option), and appends a step whenever progress changes so blocks grow with the stage's own tween.

**Tech Stack:** Astro 7, TypeScript strict, plain browser TS, Vitest (node), Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-12-17-progress-map-design.md`

**Rules for every task** (CLAUDE.md): colours only from tokens (stage colours live in `iso.css` as `light-dark()`
pairs), spacing only `--space-*`, controls ≥ 44px where they are controls, hover and press states, `npm run format`
before each commit, commits end with `Co-Authored-By: <your model> <noreply@anthropic.com>`. Work on branch
`progress-map` (already checked out); never commit to or push `main` (a push to `main` deploys). Never re-record a
baseline to hide an unintended diff; Task 6 re-records `courses` on purpose, after review.

Measured before writing this plan (CIE ΔE as `tests/unit/color.ts` computes it): the five brand top colours differ
pairwise by ≥ 18.7 (PostgreSQL vs Kubernetes, dark), stand out from the slab by ≥ 49, and `#1c1917` ink reads at
≥ 5.1:1 on each, in both themes.

---

## File map

| File                                                   | Change                                                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------------- |
| `src/lib/iso/types.ts`                                 | five `course-*` block kinds                                             |
| `src/lib/iso/labels.ts`                                | their legend words                                                      |
| `src/styles/iso.css`                                   | their `--kind-*` tokens and kind rules                                  |
| `src/lib/map.ts`                                       | new, pure: `mapCourses`, `mapScene`, names, hrefs, summary              |
| `src/lib/map-ui.ts`                                    | new, browser: `mountCourseMap()`                                        |
| `src/lib/iso/stage.ts`                                 | `setPickable` options `role` and `label`; pick attributes survive `go()` |
| `src/components/course/CourseMap.astro`                | new: card, legend, svg, caption, data                                   |
| `src/pages/courses.astro`                              | renders `CourseMap`                                                     |
| `src/layouts/Base.astro`                               | hides `[data-map]` without JavaScript                                   |
| `tests/unit/palette.test.ts`                           | brand drift check; map kind pairs                                       |
| `tests/unit/map.test.ts`                               | new                                                                     |
| `tests/unit/tile-numbers.test.ts`, `arrows.test.ts`    | also check the map scenes                                               |
| `tests/e2e/map.spec.ts`                                | new                                                                     |
| `tests/e2e/nojs.spec.ts`, `visual.spec.ts`, baselines  | map hidden without JS; `courses` re-recorded; new `map` screenshot      |
| `CLAUDE.md`                                            | document the map                                                        |

---

### Task 1: Course block kinds

**Files:** `src/lib/iso/types.ts`, `src/lib/iso/labels.ts`, `src/styles/iso.css`, `tests/unit/palette.test.ts`

- [ ] **Step 1: Write the failing drift test**

In `tests/unit/palette.test.ts`, after the `describe('the palette parser', …)` block, add:

```ts
describe('course kinds', () => {
  // The map colours each course like its header cube: the kind tokens copy the brand tokens, and must not drift.
  const COURSES = ['postgres', 'messaging', 'redis', 'kubernetes', 'observability'];
  it.each(COURSES.flatMap((c) => ['top', 'left', 'right'].map((face) => [c, face])))(
    '--kind-course-%s-%s matches the brand colour',
    (course, face) => {
      for (const theme of themes)
        expect(get(`--kind-course-${course}-${face}`, theme)).toBe(get(`--brand-${course}-${face}`, theme));
    },
  );
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run tests/unit/palette.test.ts -t "course kinds"`
Expected: FAIL, `--kind-course-postgres-top has no light hex value`.

- [ ] **Step 3: Add the kinds**

In `src/lib/iso/types.ts`, extend `BlockKind` before `| 'neutral';`:

```ts
  | 'course-postgres' // a module of a course on the progress map: the course's header cube colours
  | 'course-messaging'
  | 'course-redis'
  | 'course-kubernetes'
  | 'course-observability'
```

In `src/lib/iso/labels.ts`, add to `KIND_LABEL` before `neutral: 'other',`:

```ts
  'course-postgres': 'PostgreSQL',
  'course-messaging': 'Messaging',
  'course-redis': 'Redis',
  'course-kubernetes': 'Kubernetes',
  'course-observability': 'Observability',
```

In `src/styles/iso.css`, in `:root`, after the `--kind-neutral-*` tokens, add (hex copied from the `--brand-*`
tokens in `tokens.css`; the drift test keeps them equal):

```css
  /* Course kinds (the progress map): each course's header cube colours, from --brand-* in tokens.css. */
  --kind-course-postgres-top: light-dark(#5b8fc0, #7aa7d4);
  --kind-course-postgres-left: light-dark(#336791, #4a80b4);
  --kind-course-postgres-right: light-dark(#244c6c, #2a557c);
  --kind-course-postgres-on: light-dark(#1c1917, #1c1917);
  --kind-course-messaging-top: light-dark(#ff8a3d, #ffa366);
  --kind-course-messaging-left: light-dark(#ff6600, #ff6600);
  --kind-course-messaging-right: light-dark(#c24e00, #b34700);
  --kind-course-messaging-on: light-dark(#1c1917, #1c1917);
  --kind-course-redis-top: light-dark(#e8655c, #f0786f);
  --kind-course-redis-left: light-dark(#dc382d, #dc382d);
  --kind-course-redis-right: light-dark(#a82a22, #9c2820);
  --kind-course-redis-on: light-dark(#1c1917, #1c1917);
  --kind-course-kubernetes-top: light-dark(#5d8cec, #7ea3f0);
  --kind-course-kubernetes-left: light-dark(#326ce5, #3f78ea);
  --kind-course-kubernetes-right: light-dark(#2453b5, #2350ad);
  --kind-course-kubernetes-on: light-dark(#1c1917, #1c1917);
  --kind-course-observability-top: light-dark(#f8c040, #fbd060);
  --kind-course-observability-left: light-dark(#f5a800, #f5a800);
  --kind-course-observability-right: light-dark(#c08400, #a87500);
  --kind-course-observability-on: light-dark(#1c1917, #1c1917);
```

and after the `:is(.iso-block, .swatch)[data-kind='neutral'] { … }` rule, one rule per kind:

```css
:is(.iso-block, .swatch)[data-kind='course-postgres'] {
  --top: var(--kind-course-postgres-top);
  --left: var(--kind-course-postgres-left);
  --right: var(--kind-course-postgres-right);
  --on-top: var(--kind-course-postgres-on);
}
:is(.iso-block, .swatch)[data-kind='course-messaging'] {
  --top: var(--kind-course-messaging-top);
  --left: var(--kind-course-messaging-left);
  --right: var(--kind-course-messaging-right);
  --on-top: var(--kind-course-messaging-on);
}
:is(.iso-block, .swatch)[data-kind='course-redis'] {
  --top: var(--kind-course-redis-top);
  --left: var(--kind-course-redis-left);
  --right: var(--kind-course-redis-right);
  --on-top: var(--kind-course-redis-on);
}
:is(.iso-block, .swatch)[data-kind='course-kubernetes'] {
  --top: var(--kind-course-kubernetes-top);
  --left: var(--kind-course-kubernetes-left);
  --right: var(--kind-course-kubernetes-right);
  --on-top: var(--kind-course-kubernetes-on);
}
:is(.iso-block, .swatch)[data-kind='course-observability'] {
  --top: var(--kind-course-observability-top);
  --left: var(--kind-course-observability-left);
  --right: var(--kind-course-observability-right);
  --on-top: var(--kind-course-observability-on);
}
```

- [ ] **Step 4: Run the palette tests and the type check**

Run: `npx vitest run tests/unit/palette.test.ts && npm run check`
Expected: PASS (the drift test, plus the existing per-kind label-ink and floor-contrast tests now run on the five new
kinds), 0 errors.

- [ ] **Step 5: Commit**

```bash
npm run format
git add src/lib/iso/types.ts src/lib/iso/labels.ts src/styles/iso.css tests/unit/palette.test.ts
git commit -m "Add a block kind per course, coloured like its header cube

Co-Authored-By: <your model> <noreply@anthropic.com>"
```

---

### Task 2: The map scene

**Files:** create `src/lib/map.ts`, `tests/unit/map.test.ts`; modify `tests/unit/tile-numbers.test.ts`,
`tests/unit/arrows.test.ts`, `tests/unit/palette.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/map.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { courses } from '@/courses';
import {
  blockId,
  fullStore,
  MAP_COLS,
  mapBlockName,
  mapCourses,
  mapScene,
  mapSummary,
  moduleHref,
  moduleStats,
} from '@/lib/map';
import type { ProgressStore } from '@/lib/progress';

const data = mapCourses(courses);
const done = (keys: string[]): ProgressStore =>
  Object.fromEntries(keys.map((k, i) => [k, { step: 0, max: 0, total: 1, done: true, at: i }]));
const pg = data[0];
const disk = pg.modules[0];

describe('mapCourses', () => {
  it('lists every course in home order with its modules and lesson keys', () => {
    expect(data.map((c) => c.id)).toEqual(['postgres', 'messaging', 'redis', 'kubernetes', 'observability']);
    expect(data.reduce((n, c) => n + c.modules.length, 0)).toBe(41);
    expect(disk.number).toBe('01');
    expect(disk.title).toBe('How data sits on disk');
    expect(disk.keys).toContain('postgres/update-writes-new-row');
    expect(pg.href).toBe('/postgres/');
  });
});

describe('mapScene', () => {
  it('draws one floor: a column per module number, a row per course', () => {
    const f = mapScene(data, {}).floors![0];
    expect(f).toMatchObject({ x: 0, y: 0, cols: MAP_COLS, rows: 5 });
    expect(f.colLabels).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09']);
    expect(f.rowLabels).toEqual(['PG', 'MSG', 'RDS', 'K8S', 'OBS']);
  });

  it('starts with 41 flat grey blocks', () => {
    const blocks = mapScene(data, {}).steps[0].blocks;
    expect(blocks).toHaveLength(41);
    expect(new Set(blocks.map((b) => b.kind))).toEqual(new Set(['neutral']));
    expect(new Set(blocks.map((b) => b.h))).toEqual(new Set([0.12]));
    expect(blocks.every((b) => !b.label)).toBe(true);
  });

  it('colours a started module by course and raises it by the share of lessons done', () => {
    const one = mapScene(data, done([disk.keys[0]])).steps[0].blocks.find((b) => b.id === blockId(pg, disk))!;
    expect(one.kind).toBe('course-postgres');
    expect(one.h).toBeCloseTo(0.25 + 0.75 / disk.keys.length);
    const all = mapScene(data, done(disk.keys)).steps[0].blocks.find((b) => b.id === blockId(pg, disk))!;
    expect(all.h).toBeCloseTo(1);
  });

  it('counts a lesson in progress as started but not done', () => {
    const store: ProgressStore = { [disk.keys[0]]: { step: 2, max: 2, total: 8, done: false, at: 1 } };
    const b = mapScene(data, store).steps[0].blocks.find((x) => x.id === blockId(pg, disk))!;
    expect(b.kind).toBe('course-postgres');
    expect(b.h).toBeCloseTo(0.25);
  });

  it('puts module n of course r on tile (n, r) and leaves tile 9 empty for 8-module courses', () => {
    const blocks = mapScene(data, {}).steps[0].blocks;
    const at = (id: string) => blocks.find((b) => b.id === id)!;
    const tile = (id: string) => [Math.floor(at(id).x), Math.floor(at(id).y)];
    expect(tile('m-postgres-09')).toEqual([8, 0]);
    expect(tile('m-observability-01')).toEqual([0, 4]);
    expect(blocks.filter((b) => Math.floor(b.y) === 1)).toHaveLength(8);
  });

  it('never raises a block above 1 unit, so the row behind stays visible', () => {
    const blocks = mapScene(data, fullStore(data)).steps[0].blocks;
    expect(Math.max(...blocks.map((b) => b.h ?? 0))).toBeCloseTo(1);
  });
});

describe('names, links and the summary', () => {
  it('names a module with its course, number, title and progress', () => {
    expect(mapBlockName(pg, disk, {})).toBe('PostgreSQL · Module 01 · How data sits on disk: not started');
    expect(mapBlockName(pg, disk, done([disk.keys[0]]))).toBe(
      `PostgreSQL · Module 01 · How data sits on disk: 1 of ${disk.keys.length} done`,
    );
  });

  it('links a module to its section on the course page', () => {
    expect(moduleHref(pg, disk)).toBe('/postgres/#module-01');
  });

  it('sums the map up for a picture-only stage', () => {
    expect(mapSummary(data, {})).toBe('Progress map: 0 of 41 modules started');
    expect(mapSummary(data, done([disk.keys[0]]))).toBe('Progress map: 1 of 41 modules started');
  });

  it('counts done and started lessons per module', () => {
    expect(moduleStats(disk, {})).toEqual({ done: 0, lessons: disk.keys.length, started: false });
    expect(moduleStats(disk, done([disk.keys[0]]))).toEqual({ done: 1, lessons: disk.keys.length, started: true });
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/map.test.ts`
Expected: FAIL, `Failed to resolve import "@/lib/map"`.

- [ ] **Step 3: Write the module**

Create `src/lib/map.ts`:

```ts
/**
 * The progress map on /courses/: one block per module of every course, coloured by course and as tall as the share
 * of its lessons the reader has finished. Pure: the page builds the compact course list at build time (mapCourses)
 * and the browser turns it and the progress store into a Scene, so lesson data never ships to the browser.
 */
import { courseHref, progressKey } from '@/courses/paths';
import type { Course, CourseId } from '@/courses/types';
import type { Block, BlockKind, Scene } from './iso/types';
import type { ProgressStore } from './progress';

export interface MapModule {
  /** Two digits, as on the course page: "03". */
  number: string;
  title: string;
  /** Progress keys ("<course>/<slug>") of the module's published lessons. */
  keys: string[];
}

export interface MapCourse {
  id: CourseId;
  short: string;
  /** The course page, with the site's base path. */
  href: string;
  modules: MapModule[];
}

/** Columns on the floor: the most modules any course has. */
export const MAP_COLS = 9;

const KIND: Record<CourseId, BlockKind> = {
  postgres: 'course-postgres',
  messaging: 'course-messaging',
  redis: 'course-redis',
  kubernetes: 'course-kubernetes',
  observability: 'course-observability',
};

/** Short course names for the floor's right face (about 4 characters fit a row). */
const ROW_LABEL: Record<CourseId, string> = {
  postgres: 'PG',
  messaging: 'MSG',
  redis: 'RDS',
  kubernetes: 'K8S',
  observability: 'OBS',
};

/** Build time: every course's modules that have published lessons, with their progress keys. */
export function mapCourses(courses: Course[]): MapCourse[] {
  return courses.map((c) => ({
    id: c.id,
    short: c.short,
    href: courseHref(c.id),
    modules: c.modules
      .map((m) => ({
        number: m.number,
        title: m.title,
        keys: c.lessons.filter((l) => l.module === m.id).map((l) => progressKey(c.id, l.slug)),
      }))
      .filter((m) => m.keys.length > 0),
  }));
}

export const blockId = (c: MapCourse, m: MapModule) => `m-${c.id}-${m.number}`;

export const moduleHref = (c: MapCourse, m: MapModule) => `${c.href}#module-${m.number}`;

/** Done lessons (`done: true`, as on the course page), lessons, and whether any lesson has saved progress. */
export function moduleStats(m: MapModule, store: ProgressStore) {
  const done = m.keys.filter((k) => store[k]?.done).length;
  return { done, lessons: m.keys.length, started: m.keys.some((k) => store[k]) };
}

/** What a block is called when it is a link. */
export function mapBlockName(c: MapCourse, m: MapModule, store: ProgressStore) {
  const s = moduleStats(m, store);
  return `${c.short} · Module ${m.number} · ${m.title}: ${s.started ? `${s.done} of ${s.lessons} done` : 'not started'}`;
}

/** The name of the picture-only map (narrow screens). */
export function mapSummary(data: MapCourse[], store: ProgressStore) {
  const all = data.flatMap((c) => c.modules);
  const started = all.filter((m) => moduleStats(m, store).started).length;
  return `Progress map: ${started} of ${all.length} modules started`;
}

/** A store in which every lesson is done: the frame the map's viewBox is cut to, so it never jumps. */
export function fullStore(data: MapCourse[]): ProgressStore {
  const keys = data.flatMap((c) => c.modules.flatMap((m) => m.keys));
  return Object.fromEntries(keys.map((k) => [k, { step: 0, max: 0, total: 1, done: true, at: 0 }]));
}

/**
 * One floor (a column per module number, a row per course, back to front in home order) and one step of blocks.
 * Not started: flat and grey. Started: the course's kind, 0.25 tall plus 0.75 × the share done, so a finished
 * module is 1 unit tall, the most a block may rise without covering the block one row behind it.
 */
export function mapScene(data: MapCourse[], store: ProgressStore): Scene {
  const blocks: Block[] = data.flatMap((c, row) =>
    c.modules.map((m, col) => {
      const s = moduleStats(m, store);
      return {
        id: blockId(c, m),
        x: col + 0.14,
        y: row + 0.14,
        h: s.started ? 0.25 + (0.75 * s.done) / s.lessons : 0.12,
        kind: s.started ? KIND[c.id] : 'neutral',
      };
    }),
  );
  return {
    floors: [
      {
        x: 0,
        y: 0,
        cols: MAP_COLS,
        rows: data.length,
        colLabels: Array.from({ length: MAP_COLS }, (_, i) => String(i + 1).padStart(2, '0')),
        rowLabels: data.map((c) => ROW_LABEL[c.id]),
      },
    ],
    legend: [...data.map((c) => ({ kind: KIND[c.id], label: c.short })), { kind: 'neutral', label: 'not started' }],
    steps: [{ title: 'Progress', body: '', blocks }],
  };
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run tests/unit/map.test.ts`
Expected: PASS. If `c.short` differs from the names the tests expect ("PostgreSQL"), read `src/courses/*/index.ts`
and fix the test's expected strings, not the course data.

- [ ] **Step 5: Run the stage checks on the map too**

In `tests/unit/tile-numbers.test.ts` and `tests/unit/arrows.test.ts`, add the imports

```ts
import { courses } from '@/courses';
import { fullStore, mapCourses, mapScene } from '@/lib/map';
```

and extend each file's `scenes` list:

```ts
const mapData = mapCourses(courses);
const scenes: [string, Scene][] = [
  ...lessons.map((l) => [l.slug, l.scene] as [string, Scene]),
  ['hero', heroScene],
  ['map, nothing done', mapScene(mapData, {})],
  ['map, everything done', mapScene(mapData, fullStore(mapData))],
];
```

In `tests/unit/palette.test.ts`, after the loop that fills `pairs` from lessons, add the map's kinds:

```ts
  // The progress map draws all five course kinds and neutral in one scene.
  const mapKinds = ['course-postgres', 'course-messaging', 'course-redis', 'course-kubernetes', 'course-observability', 'neutral'].sort();
  for (let i = 0; i < mapKinds.length; i++)
    for (let j = i + 1; j < mapKinds.length; j++) pairs.add(`${mapKinds[i]}|${mapKinds[j]}`);
```

- [ ] **Step 6: Run the whole unit suite and the type check**

Run: `npm test && npm run check`
Expected: PASS, 0 errors. If a map colour pair fails ΔE ≥ 15 (neutral against a course), stop and report it with the
measured value; do not change brand colours.

- [ ] **Step 7: Commit**

```bash
npm run format
git add src/lib/map.ts tests/unit/map.test.ts tests/unit/tile-numbers.test.ts tests/unit/arrows.test.ts tests/unit/palette.test.ts
git commit -m "Build the progress map scene from courses and saved progress

Co-Authored-By: <your model> <noreply@anthropic.com>"
```

---

### Task 3: Links in the stage's pick mode

**Files:** `src/lib/iso/stage.ts`

`setPickable(true, { onPick, name, labelledBy? })` exists (part A). It makes the svg a `group` and every block a
`role="button"` with `tabindex="0"` and an `aria-label`; click and Enter/Space call `onPick(id)`. The map needs links,
a plain group name, and blocks that keep their attributes and refresh their names when `go()` adds or changes them.

- [ ] **Step 1: Read the current code**

Read `src/lib/iso/stage.ts` around `setPickable`, `pickedId`, the constructor's click and keydown listeners, `build()`
and `go()`.

- [ ] **Step 2: Extend the pick options**

Change the option type everywhere it appears (overload and implementation) to:

```ts
{
  onPick: (id: string) => void;
  name: (id: string) => string;
  /** Id of an element naming the stage group (a question's prompt). */
  labelledBy?: string;
  /** Plain name for the stage group when there is no labelling element. Default "Stage: pick a block". */
  label?: string;
  /** button (default): Enter or Space picks. link: Enter only, as for any link. */
  role?: 'button' | 'link';
}
```

Store the role in a field `private pickRole: 'button' | 'link' = 'button';` set in `setPickable`. Use
`pick.label ?? 'Stage: pick a block'` where the fixed label is set today.

- [ ] **Step 3: Give blocks their attributes in one place**

Add a private method and use it in `setPickable`'s loop:

```ts
  /** Pick attributes on one block: on while picking, removed otherwise. */
  private applyPick(node: Node) {
    if (this.onPick) {
      node.g.setAttribute('role', this.pickRole);
      node.g.setAttribute('tabindex', '0');
      node.g.setAttribute('aria-label', this.pickNamer?.(node.s.id) ?? node.s.id);
    } else {
      for (const attr of ['role', 'tabindex', 'aria-label']) node.g.removeAttribute(attr);
    }
  }
```

In `go()`, after the "Entering and changing blocks" loop has built or reshaped a node (for both new and existing
nodes), call `this.applyPick(node)` (for new nodes `this.applyPick(fresh)`), so a block added while picking is a
button or link at once and every name is current.

- [ ] **Step 4: Links answer Enter only**

In the constructor's keydown listener, ignore Space for links:

```ts
      if (e.key === ' ' && this.pickRole === 'link') return;
```

placed before `e.preventDefault()`, so Space keeps scrolling the page as it does on any link.

- [ ] **Step 5: Type check and the part A tests**

Run: `npm run check && npx playwright test tests/e2e/questions.spec.ts --project=desktop`
Expected: 0 errors; all question tests still pass (default role stays `button`).

- [ ] **Step 6: Commit**

```bash
npm run format
git add src/lib/iso/stage.ts
git commit -m "Let the stage's pick mode make links with a plain name, and keep pick attributes across steps

Co-Authored-By: <your model> <noreply@anthropic.com>"
```

---

### Task 4: The map on /courses/

**Files:** create `src/components/course/CourseMap.astro`, `src/lib/map-ui.ts`; modify `src/pages/courses.astro`,
`src/layouts/Base.astro`

- [ ] **Step 1: The browser script**

Create `src/lib/map-ui.ts`:

```ts
/**
 * Mounts the progress map ([data-map], see CourseMap.astro): draws it with IsoStage, keeps the viewBox at the
 * "everything finished" frame so growing blocks never move the page, makes blocks links from 640px, and on every
 * progress change appends a step so blocks grow with the stage's own tween.
 */
import { IsoStage, sceneViewBox } from './iso/stage';
import {
  blockId,
  fullStore,
  mapBlockName,
  mapScene,
  mapSummary,
  moduleHref,
  type MapCourse,
  type MapModule,
} from './map';
import { readProgress, watchProgress } from './progress';

export function mountCourseMap() {
  const root = document.querySelector<HTMLElement>('[data-map]');
  const svg = root?.querySelector<SVGSVGElement>('[data-map-stage]');
  if (!root || !svg) return;
  const data: MapCourse[] = JSON.parse(root.querySelector('[data-map-data]')?.textContent ?? '[]');
  const byId = new Map<string, { c: MapCourse; m: MapModule }>(
    data.flatMap((c) => c.modules.map((m) => [blockId(c, m), { c, m }] as const)),
  );

  let store = readProgress();
  const scene = mapScene(data, store);
  const stage = new IsoStage(svg, scene);
  svg.setAttribute('viewBox', sceneViewBox(mapScene(data, fullStore(data))));
  stage.go(0, { instant: true });

  const wide = matchMedia('(min-width: 640px)');
  const links = () => {
    if (wide.matches) {
      stage.setPickable(true, {
        role: 'link',
        label: 'Progress map',
        name: (id) => {
          const e = byId.get(id);
          return e ? mapBlockName(e.c, e.m, store) : id;
        },
        onPick: (id) => {
          const e = byId.get(id);
          if (e) location.assign(moduleHref(e.c, e.m));
        },
      });
    } else {
      stage.setPickable(false);
      svg.setAttribute('aria-label', mapSummary(data, store));
    }
  };
  links();
  wide.addEventListener('change', links);

  // watchProgress calls back at once with the store we already drew; only later changes add a step.
  let first = true;
  watchProgress((next) => {
    if (first) {
      first = false;
      return;
    }
    store = next;
    scene.steps.push(mapScene(data, store).steps[0]);
    stage.go(scene.steps.length - 1);
    if (!wide.matches) svg.setAttribute('aria-label', mapSummary(data, store));
  });
  root.classList.add('is-ready');
}
```

- [ ] **Step 2: The component**

Create `src/components/course/CourseMap.astro`:

```astro
---
/**
 * The progress map on /courses/: one block per module of every course (src/lib/map.ts), drawn by the lesson stage
 * and mounted by src/lib/map-ui.ts. The course list is embedded as JSON at build time, so the browser never loads
 * lesson data. Hidden without JavaScript (Base.astro).
 */
import { courses } from '@/courses';
import { legendFor } from '@/lib/iso/labels';
import { sceneViewBox } from '@/lib/iso/stage';
import { fullStore, mapCourses, mapScene } from '@/lib/map';

const data = mapCourses(courses);
const frame = mapScene(data, fullStore(data));
const legend = legendFor(frame);
const json = JSON.stringify(data).replace(/</g, '\\u003c');
---

<section class="wrap map" data-map aria-labelledby="map-title">
  <h2 id="map-title" class="map__title">Your progress</h2>
  <div class="map__card">
    <ul class="map__legend" aria-label="Legend">
      {
        legend.map((l) => (
          <li>
            <span class="swatch" data-kind={l.kind} />
            {l.label}
          </li>
        ))
      }
    </ul>
    <svg class="map__stage" data-map-stage viewBox={sceneViewBox(frame)} role="img" aria-label="Progress map"></svg>
    <p class="map__caption">Each block is a module. It rises as you finish its lessons.</p>
  </div>
  <script type="application/json" data-map-data is:inline set:html={json} />
</section>

<script>
  import { mountCourseMap } from '@/lib/map-ui';
  mountCourseMap();
</script>

<style>
  .map {
    display: grid;
    gap: var(--space-4);
    padding-top: var(--space-8);
  }
  .map__title {
    font: 500 var(--step--1) / 1.4 var(--font-mono);
    color: var(--accent);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .map__card {
    display: grid;
    gap: var(--space-4);
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background:
      radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--grid-dot) 12%, transparent) 1px, transparent 0) 0 0 /
        22px 22px,
      var(--bg-raise);
    padding: var(--space-5) var(--space-6);
  }
  .map__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    font: 500 0.75rem/1.4 var(--font-mono);
    color: var(--text-muted);
  }
  .map__legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  /* Wide, but never taller than about half a laptop screen; the drawing stays centred. */
  .map__stage {
    display: block;
    width: 100%;
    height: auto;
    max-height: 26rem;
  }
  .map__caption {
    font-size: var(--step--1);
    color: var(--text-muted);
  }
  @media (max-width: 520px) {
    .map__card {
      padding: var(--space-4) var(--space-2);
    }
  }
</style>
```

- [ ] **Step 3: Render it**

In `src/pages/courses.astro`, import `CourseMap from '@/components/course/CourseMap.astro'` and render
`<CourseMap />` between `</header>` and `<section class="wrap all-list" …>`. Update the page's doc comment: "a
short header with the totals, the progress map (CourseMap), then one wide panel per course".

- [ ] **Step 4: Hide it without JavaScript**

In `src/layouts/Base.astro`, add `[data-map],` to the selector list inside the `<noscript><style is:inline>` block.

- [ ] **Step 5: Check, build, look**

Run: `npm run check && npm run build`
Expected: 0 errors; build succeeds. Do not start servers (the controller checks it in the browser).

- [ ] **Step 6: Commit**

```bash
npm run format
git add src/lib/map-ui.ts src/components/course/CourseMap.astro src/pages/courses.astro src/layouts/Base.astro
git commit -m "Show a progress map on /courses/: one block per module, a link to it from 640px

Co-Authored-By: <your model> <noreply@anthropic.com>"
```

---

### Task 5: End-to-end tests

**Files:** create `tests/e2e/map.spec.ts`; modify `tests/e2e/nojs.spec.ts`

- [ ] **Step 1: Write the tests**

Create `tests/e2e/map.spec.ts`:

```ts
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { seedProgress } from './fixtures';

const map = (page: Page) => page.locator('[data-map]');
const stage = (page: Page) => page.locator('[data-map-stage]');
const block = (page: Page, id: string) => stage(page).locator(`.iso-blocks [data-id="${id}"]`);
const open = async (page: Page) => {
  await page.goto('/courses/');
  await expect(map(page)).toHaveClass(/\bis-ready\b/);
};
const wide = (name: string) => !name.startsWith('mobile');

test('draws 41 flat grey blocks with nothing saved', async ({ page }) => {
  await open(page);
  await expect(stage(page).locator('.iso-blocks [data-id]')).toHaveCount(41);
  await expect(stage(page).locator('.iso-blocks [data-kind="neutral"]')).toHaveCount(41);
});

test('a finished lesson colours and raises its module', async ({ page }) => {
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  await expect(block(page, 'm-postgres-01')).toHaveAttribute('data-kind', 'course-postgres');
  const h = async (id: string) => (await block(page, id).boundingBox())!.height;
  expect(await h('m-postgres-01')).toBeGreaterThan(await h('m-postgres-02'));
});

test('from 640px every block is a link named for its module', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  await expect(stage(page)).toHaveAttribute('role', 'group');
  await expect(stage(page)).toHaveAttribute('aria-label', 'Progress map');
  await expect(stage(page).getByRole('link')).toHaveCount(41);
  await expect(
    stage(page).getByRole('link', { name: /^PostgreSQL · Module 01 · How data sits on disk: 1 of \d+ done$/ }),
  ).toBeVisible();
  await expect(
    stage(page).getByRole('link', { name: /^Redis · Module 01 · .+: not started$/ }),
  ).toHaveCount(1);
});

test('Enter on a block opens its module, Space does not', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  const b = block(page, 'm-postgres-03');
  await b.focus();
  await page.keyboard.press(' ');
  await expect(page).toHaveURL(/\/courses\/$/);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/postgres\/#module-03$/);
});

test('a click opens the module', async ({ page }, info) => {
  test.skip(!wide(info.project.name));
  await open(page);
  await block(page, 'm-redis-02').click();
  await expect(page).toHaveURL(/\/redis\/#module-02$/);
});

test('below 640px the map is a picture with a summary', async ({ page }, info) => {
  test.skip(wide(info.project.name));
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  await expect(stage(page)).toHaveAttribute('role', 'img');
  await expect(stage(page)).toHaveAttribute('aria-label', 'Progress map: 1 of 41 modules started');
  await expect(stage(page).getByRole('link')).toHaveCount(0);
});

test('a lesson finished in another tab raises its block', async ({ page }) => {
  await open(page);
  await expect(block(page, 'm-redis-01')).toHaveAttribute('data-kind', 'neutral');
  await page.evaluate(() => {
    const data = JSON.parse(document.querySelector('[data-map-data]')!.textContent!);
    const key = data[2].modules[0].keys[0];
    localStorage.setItem(
      'system-guru:progress:v2',
      JSON.stringify({ [key]: { step: 0, max: 0, total: 1, done: true, at: 1 } }),
    );
    window.dispatchEvent(new CustomEvent('system-guru:progress'));
  });
  await expect(block(page, 'm-redis-01')).toHaveAttribute('data-kind', 'course-redis');
});

test('no serious accessibility problems with the map', async ({ page }) => {
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await open(page);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious).toEqual([]);
});
```

- [ ] **Step 2: No JavaScript**

In `tests/e2e/nojs.spec.ts`, add `'[data-map]'` to `jsOnly` and `'/courses/'` to `pages`.

- [ ] **Step 3: Run them**

Run: `npx playwright test tests/e2e/map.spec.ts tests/e2e/nojs.spec.ts`
Expected: PASS on all four projects. A failing test means fix the code (Tasks 3–4), unless the test contradicts the
spec; say which in the report.

- [ ] **Step 4: Commit**

```bash
npm run format
git add tests/e2e/map.spec.ts tests/e2e/nojs.spec.ts
git commit -m "Test the progress map end to end: heights, links, keys, narrow screens, live updates

Co-Authored-By: <your model> <noreply@anthropic.com>"
```

---

### Task 6: Baselines

**Files:** `tests/e2e/visual.spec.ts`; baselines under `tests/e2e/__screenshots__/`

- [ ] **Step 1: See what moved**

Run: `npx playwright test tests/e2e/visual.spec.ts tests/e2e/styles.spec.ts`
Expected: only `looks the same: courses` and `styles are the same: courses` fail, on all four projects (the new card).
Open the diff images under `test-results/` and confirm the only change is the map card between the header and the
panels. Any other failing page is a bug: stop and fix it.

- [ ] **Step 2: Add the map screenshot**

Append to `tests/e2e/visual.spec.ts` (add `import { seedProgress } from './fixtures';` at the top):

```ts
test('looks the same: map', async ({ page }) => {
  await seedProgress(page, {
    'update-writes-new-row': { step: 7, total: 8, done: true },
    'table-pages': { step: 5, total: 6, done: true },
    'btree-levels': { step: 3, total: 8 },
    'messaging/consumer-groups': { step: 7, total: 8, done: true },
  });
  await page.goto('/courses/');
  await expect(page.locator('[data-map]')).toHaveClass(/\bis-ready\b/);
  await settle(page);
  await expect(page.locator('[data-map]')).toHaveScreenshot('map.png');
});
```

- [ ] **Step 3: Re-record only the intended baselines**

Run: `npx playwright test tests/e2e/visual.spec.ts tests/e2e/styles.spec.ts -g "same: (courses|map)$" --update-snapshots`
Then open the new `courses.png` and `map.png` for all four projects with the Read tool and check: the card sits
between the header and the panels, blocks read clearly in both themes, the legend wraps cleanly at 375, nothing is
clipped.

- [ ] **Step 4: Run the whole suite**

Run: `npm run verify` (several minutes; long timeout or background).
Expected: PASS. No baseline other than `courses` (screenshot and styles) and the new `map` changed.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e/visual.spec.ts tests/e2e/__screenshots__
git commit -m "Re-record the courses baselines for the progress map; add a map screenshot

Co-Authored-By: <your model> <noreply@anthropic.com>"
```

---

### Task 7: Document

**Files:** `CLAUDE.md`

- [ ] **Step 1: Update CLAUDE.md**

- Layout: `lib/map.ts` (pure scene builder for the progress map), `lib/map-ui.ts` (mounts it),
  `components/course/CourseMap.astro`; `tests/e2e/map.spec.ts`.
- Pages → All courses: the map between the header and the panels: one block per module, coloured by course, height
  by share done; links from 640px to `/<course>/#module-NN`; a picture with a summary below 640px; hidden without
  JavaScript; viewBox fixed to the everything-finished frame.
- How the stage works: the five `course-*` kinds copy the `--brand-*` colours (a palette test keeps them equal);
  `setPickable` takes `role: 'link'` and `label`.
- Visual regression tests: the `map` screenshot; `courses` now holds the map card.

- [ ] **Step 2: Format and commit**

```bash
npx prettier --write CLAUDE.md
git add CLAUDE.md
git commit -m "Document the progress map in CLAUDE.md

Co-Authored-By: <your model> <noreply@anthropic.com>"
```
