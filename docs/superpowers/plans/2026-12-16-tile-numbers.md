# Tile numbers on the slab face — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tile numbers on stage floors are never hidden. Today each number sits in its tile's front-left corner, so a block standing on that tile hides most of it (in nearly every lesson). Move the numbers of single-row floors onto the slab's front face, directly under their tile, where no block can cover them, and add a test that proves it for every lesson and step.

**Architecture:**
- **Pure geometry in `src/lib/iso/stage.ts`:** `SLAB_H` and `faceNumberMarks(floor)` say where each face number goes. Both the renderer and a new unit test use them.
- **The new test** projects every block of every step, and every floor slab, to screen polygons and checks them against the number marks with a separating-axis test.
- **Multi-row floors are unchanged:** four lessons keep their numbers inside the tiles.
- **Floor labels stay** in the top front strip, moved 0.05 back from the edge.

**Tech Stack:** Astro 7.5, TypeScript strict, Vitest, Playwright.

**Prototype result (2026-12-16, discarded after review):**
- With the slab 0.42 deep (was 0.35), numbers on the front face at baseline `z = −SLAB_H + 0.08`, and labels at `rows + 0.22` (was 0.27), "Why UPDATE writes a new row" shows all 8 numbers clear of blocks and label, in both themes.
- An exact polygon check found one lesson where something covers a face number: `toast`, where TOAST chunks 0–2 cover heap numbers 4–6. `TOAST_X = 5, TOAST_Y = 3` clears it and keeps chunk 0 in row 4's column (x − y = 2), so the arrows are unchanged.
- Light `--stage-slot` `#655f53` reads 4.54:1 on the face colour. `#5a554b` reads 5.31 on the face and 6.05 on the top. Dark `#808a98` reads 5.33 on the face.

**Ground rules:**
- Work on a new branch `tile-numbers` from `main`. Run `npm run format` before each commit. End commit messages with the repo's Co-Authored-By line.
- `npm run verify` must pass at the end of Tasks 1 and 3. Task 2 ends with `npm test` and `npm run check` green
  and the stage snapshots knowingly failing, because Task 3 re-records them all at once after the TOAST move.
- Task 3 changes every stage on purpose. Review the diff images, then re-record with `npx playwright test --update-snapshots=all`, run the suite twice more, and name what changed in the commit.

---

### Task 1: Geometry helpers and the coverage test (failing first)

**Files:**
- Modify: `src/lib/iso/stage.ts` (exports only; the renderer is not changed yet)
- Create: `tests/unit/tile-numbers.test.ts`

- [ ] **Step 1: Write `tests/unit/tile-numbers.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { heroScene } from '@/components/home/hero-scene';
import { lessons } from '@/lessons';
import { faceNumberMarks, floorsOf, project, solid, type ScreenPoint } from '@/lib/iso/stage';
import type { Scene } from '@/lib/iso/types';

/** Convex hull (monotone chain) of screen points. */
function hull(points: ScreenPoint[]): ScreenPoint[] {
  const s = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: ScreenPoint, a: ScreenPoint, b: ScreenPoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (pts: ScreenPoint[]) => {
    const out: ScreenPoint[] = [];
    for (const p of pts) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(s), ...half([...s].reverse())];
}

/** Separating-axis test for two convex polygons; touching edges do not count as overlap. */
function overlaps(a: ScreenPoint[], b: ScreenPoint[]) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const n = { x: q.y - p.y, y: p.x - q.x };
      const pa = a.map((v) => v.x * n.x + v.y * n.y);
      const pb = b.map((v) => v.x * n.x + v.y * n.y);
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
    }
  }
  return true;
}

/** Everything that covers a face number: blocks and floor slabs in front of it (larger y). */
function coveredNumbers(scene: Scene) {
  const floors = floorsOf(scene);
  const marks = floors.flatMap((f, fi) => faceNumberMarks(f).map((m) => ({ ...m, fi })));
  const found = new Set<string>();
  scene.steps.forEach((step, si) => {
    for (const b of step.blocks) {
      const s = solid(b);
      const corners: ScreenPoint[] = [];
      for (const dx of [0, s.w]) for (const dy of [0, s.d]) for (const dz of [0, s.h]) corners.push(project(s.x + dx, s.y + dy, s.z + dz));
      const shape = hull(corners);
      for (const m of marks) if (s.y >= m.faceY && overlaps(shape, m.box)) found.add(`step ${si + 1}: ${b.id} covers tile ${m.n}`);
    }
  });
  floors.forEach((g, gi) => {
    const top = (
      [
        [g.x - 0.3, g.y - 0.3],
        [g.x + g.cols + 0.3, g.y - 0.3],
        [g.x + g.cols + 0.3, g.y + g.rows + 0.3],
        [g.x - 0.3, g.y + g.rows + 0.3],
      ] as const
    ).map(([x, y]) => project(x, y, 0));
    for (const m of marks) if (m.fi !== gi && g.y - 0.3 >= m.faceY && overlaps(top, m.box)) found.add(`floor ${gi} covers tile ${m.n}`);
  });
  return [...found];
}

const scenes: [string, Scene][] = [...lessons.map((l) => [l.slug, l.scene] as [string, Scene]), ['hero', heroScene]];

describe('tile numbers on the slab face', () => {
  it('only single-row numbered floors print on the face', () => {
    expect(faceNumberMarks({ x: 0, y: 0, cols: 3, rows: 1 })).toHaveLength(3);
    expect(faceNumberMarks({ x: 0, y: 0, cols: 3, rows: 2 })).toHaveLength(0);
    expect(faceNumberMarks({ x: 0, y: 0, cols: 3, rows: 1, numbers: false })).toHaveLength(0);
  });

  it.each(scenes)('%s: no block or floor covers a tile number', (_slug, scene) => {
    expect(coveredNumbers(scene)).toEqual([]);
  });
});
```

- [ ] **Step 2: Add the exports to `src/lib/iso/stage.ts`**

Near the top, after `const DURATION = 720;`:

```ts
/** Floor slab depth in grid units: deep enough to print a tile number on its front face. */
export const SLAB_H = 0.42;
```

and replace every literal `0.35` that means slab depth with `SLAB_H`. There are three: `sceneViewBox`'s floor `box(…, -0.35, …, 0.35)` and the floor loop's `h = 0.35`.

Export a point type and the mark helper (after `floorsOf`):

```ts
export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Where a single-row floor prints its tile numbers: on the slab's front face, centred under each tile,
 * baseline 0.08 above the slab's bottom edge. `box` is the digits' screen area (about 7.5 px tall and
 * 6.8 px per digit, 10 px JetBrains Mono); `faceY` is the face's grid y. Multi-row floors return none and keep
 * their numbers inside the tiles.
 */
export function faceNumberMarks(f: Floor) {
  if (f.numbers === false || f.rows !== 1) return [];
  const faceY = f.y + f.rows + 0.3;
  return Array.from({ length: f.cols }, (_, i) => {
    const at = project(f.x + i + 0.5, faceY, -SLAB_H + 0.08);
    const half = (String(i + 1).length * 6.8) / 2;
    const box: ScreenPoint[] = [
      { x: at.x - half, y: at.y - 7.5 },
      { x: at.x + half, y: at.y - 7.5 },
      { x: at.x + half, y: at.y },
      { x: at.x - half, y: at.y },
    ];
    return { n: i + 1, at, faceY, box };
  });
}
```

`project` already returns `{ x, y }`, and `ScreenPoint` matches it.

- [ ] **Step 3: Run the test and watch it fail.** Run `npm test -- tests/unit/tile-numbers.test.ts`. Expected: one failure, `toast` (for example "step 3: c0 covers tile 4"). Every other lesson and the hero pass. If more lessons fail, list them in the report before going on.

- [ ] **Step 4: Commit the test with the toast case skipped.** Mark the toast case with a known-failure skip, so `verify` stays green until Task 3: `it.each(scenes.filter(([s]) => s !== 'toast'))` plus a separate `it.skip('toast: …')` with the comment `// Enabled in Task 3 (TOAST floor moves).` Commit with the message "Add tile-number placement geometry and a coverage test".

---

### Task 2: Draw the numbers on the face

**Files:**
- Modify: `src/lib/iso/stage.ts` (floor loop), `src/styles/iso.css` (light `--stage-slot`), `tests/unit/palette.test.ts`

- [ ] **Step 1: The renderer.** In the floor loop, replace the per-tile number code with the following. Single-row floors print on the face, using `faceNumberMarks`; multi-row floors keep today's in-tile number.

```ts
      const marks = faceNumberMarks(f);
      for (const m of marks) {
        const t = el('text', {
          class: 'iso-slot',
          'text-anchor': 'middle',
          // On the front face: x runs along the grid's x axis, y straight down the screen.
          transform: `matrix(0.8 0.4 0 1 ${m.at.x.toFixed(1)} ${m.at.y.toFixed(1)})`,
        });
        t.textContent = String(m.n);
        g.append(t);
      }
```

In the existing `for j / for i` tile loop, keep drawing the tile polygons. Draw the in-tile number only when `f.numbers !== false && f.rows > 1` (multi-row floors), as today.

Move the floor label from `plane(f.x, f.y + f.rows + 0.27)` to `plane(f.x, f.y + f.rows + 0.22)`, so it clears the face numbers below it.

- [ ] **Step 2: Contrast.** The numbers now sit on `--stage-slab-left` (the front face colour).
  - In `src/styles/iso.css`, change `--stage-slot` to `light-dark(#5a554b, #808a98)` (the light value was `#655f53`).
  - In `tests/unit/palette.test.ts`, add the pair `['--stage-slot', '--stage-slab-left']` to `PAIRS`.
  - Run `npm test`; all palette cases pass.

- [ ] **Step 3: Look at it.** On the dev server at 1440, in both themes, check:
  - `update-writes-new-row` step 4: all 8 numbers on the face, clear of "ACCOUNTS · PAGE 0";
  - `table-pages` step 1;
  - `vacuum-cleans-up` step 4;
  - `gist-exclusion` step 5 (two floors);
  - the home hero;
  - one multi-row lesson (`window-functions`): unchanged.

  Save the PNGs to the scratchpad and look at them.

- [ ] **Step 4: Commit** without re-recording yet (the stage snapshots fail until Task 3 re-records them all together). Run `npm test` and `npm run check`; Playwright stage, home and lesson snapshots are expected to fail at this point, so do not run `verify`. Use the message "Draw tile numbers on the slab's front face".

---

### Task 3: Move the TOAST floor, enable the test, re-record

**Files:**
- Modify: `src/lessons/toast.ts`, `tests/unit/tile-numbers.test.ts`, every stage, home and lesson snapshot

- [ ] **Step 1:** In `src/lessons/toast.ts`, set `TOAST_X = 5` and `TOAST_Y = 3`. Update the comment above them: chunk 0 stays directly in front of row 4 (x − y = 2, unchanged), and the floor sits 3 back so its chunks clear the heap page's face numbers.

- [ ] **Step 2:** Remove the toast skip in `tile-numbers.test.ts`. Run `npm test`; all cases pass.

- [ ] **Step 3:** Look at `toast` steps 1, 3 and 5 at 1440 and 375, in both themes: heap numbers 1–6 readable, chunks clear of them, and arrows from row 4 as before.

- [ ] **Step 4: Snapshots.** Run `npx playwright test`. Expected failures:
  - every stage snapshot (numbers moved, slab deeper);
  - `home` (hero stage);
  - `lesson` (stage and legend area).

  Nothing outside the stage SVGs should change. Confirm that with a diff of the style JSON outside `svg` paths. Then re-record with `npx playwright test --update-snapshots=all` and run the suite twice more.

- [ ] **Step 5: Docs.** In CLAUDE.md "How the stage works":
  - Replace the floor-spacing line with: "Single-row floors print tile numbers on the slab's front face. `npm test` (tile-numbers.test.ts) fails if any block or floor in front covers one, in any step. Keep floors apart in y by at least 2, and by 3 where a front floor's blocks stand in the columns of a numbered floor behind it."
  - Note that multi-row floors keep their numbers inside the tiles.

- [ ] **Step 6:** Run `npm run verify`, then commit with the message "Move the TOAST floor clear of the heap page's numbers; re-record stages". In the body, list the re-recorded snapshots.
