# Progress map — design

Agreed 2026-12-17. Part B of four that make the site more active (A lesson questions, shipped; B progress map; C
what-if switches; D playground). An isometric map on `/courses/` shows the reader's progress through every course,
one block per module, drawn by the same stage as the lessons.

Decisions taken with the user:

- Place: the all-courses page (`/courses/`) only. Course pages and the home page stay as they are.
- Unit: one block per module (41 modules: PostgreSQL 9, the other four courses 8 each), not per lesson, so blocks
  are big enough to click.
- Use: clicking a block opens that module's section on its course page.

## Out of scope

A per-course map on course pages, a map on the home page, per-lesson blocks, filters, sharing or exporting the map,
any server or account.

---

## Look

- **Place:** on `/courses/`, between the page header and the course panels (`CoursePanels`), in a card styled like
  a lesson's `.stage-card` (border, raised background, legend at the top).
- **Floor:** one floor, 9 columns × 5 rows. A row per course, in home order from back to front (PostgreSQL in the back row,
  Observability in the front row). A tile per
  module, module 01 in column 1. `colLabels` print `01`–`09` on the front face, `rowLabels` print short course names
  on the right face (`PG`, `MSG`, `RDS`, `K8S`, `OBS`). A block's column is its module number, so a module without
  lessons would leave its tile empty rather than shift the rest; a test checks every module number fits the 9 columns. Courses with 8 modules
  leave tile 9 empty.
- **Blocks:** one per module, id `m-<course>-<module number>` (`m-postgres-03`), no label (the legend and the floor say what they are).
  - Not started (no lesson of the module has saved progress): kind `neutral`, flat (`h` 0.12).
  - Started: the course's kind (below), `h = 0.25 + 0.75 × done / lessons`, so a finished module is 1 unit tall. 1 unit
    is the most a block may rise without covering the block one row behind it on the same `x − y` diagonal.
  - "Done" means `done: true` in the progress store, the same rule the course page uses (`statusCounts`).
- **Colours:** five new block kinds, `course-postgres`, `course-messaging`, `course-redis`, `course-kubernetes`,
  `course-observability`, whose `--kind-*-top|left|right` reuse the header cube's `--brand-<id>-top|left|right`
  tokens (already `light-dark()` pairs). `--kind-*-on` gets an ink that passes the flat-label test even though map
  blocks carry no labels. The palette tests run on them like on every kind: distinct from the floor in both themes,
  and ΔE ≥ 15 between each pair, since all five share one scene.
- **Legend:** the five course names with their swatches, then a grey swatch for "none yet". **Caption** under the stage, in muted text: "Each block is
  a module. It rises as you finish its lessons."
- **Motion:** the map draws at once on load (`go(0, { instant: true })`). When progress changes while the page is
  open (another tab, or a reset), the map replaces its single step and redraws. Heights change at once (the stage
  tweens moves, not heights); a module that becomes started recolours with the stage's hop (zero length under
  reduced motion). Updates that change nothing are skipped. No loop, no autoplay, no ring pulse.

## Use

- **From 640px wide, every block is a link.** The stage's pick mode from part A gets a link variant:
  `setPickable(true, { onPick, name, role: 'link', label })` gives each block `role="link"`, `tabindex="0"` and an
  `aria-label` such as "PostgreSQL · Module 03 · How the planner decides: 2 of 6 done" ("not started" when nothing
  is saved). Enter opens it (links do not answer Space). Cmd/Ctrl/Shift-click and middle-click (`auxclick`) open
  it in a new tab. The svg becomes a `group` named "Progress map"; it gets `tabindex="-1"` only for buttons.
- Hover and keyboard focus light the block's outline in `--accent`, as in pick mode; a press nudges it.
- A click or Enter goes to `courseHref(course) + '#module-<number>'` (`module-03`: the anchor the course page's
  module sections and jump bar already use). Built with `withBase()` through `courseHref`, never a literal path.
- Tab order follows the stage's paint order (back row first). Acceptable for a 41-block map; noted, not fixed.
- **Below 640px** blocks would be about 27px wide, under the 44px minimum, so the map is a picture only: no roles,
  no tabindex, `role="img"` with a name that sums it up ("Progress map: 12 of 41 modules started"). The course
  panels below still link to every module.
- **Without JavaScript** the card is hidden (`<noscript><style>`, as for other script-only parts).

## Code

- `src/lib/map.ts` (new, pure, no DOM): `mapCourses(liveCourses)` boils the courses down at build time to a compact
  list (modules with their lesson keys, no lesson data); the page embeds it as JSON. `mapScene(data, store): Scene`
  builds the floor, the legend and one step of blocks; `fullStore(data)` is a store with every lesson done, whose
  scene gives the fixed viewBox frame; `mapSummary` the text for the picture-only map; `moduleHref`, `blockId`,
  `moduleStats(module, store)` (`{ done, lessons, started }`) and `mapBlockName(...)` the link and the accessible
  name. Unit-tested in `tests/unit/map.test.ts`.
- `src/lib/iso/types.ts` and `iso.css`: the five course kinds; `labels.ts`: their legend words (course short names).
- `src/lib/iso/stage.ts`: `setPickable` takes `PickOptions` `{ onPick(id, event), name, labelledBy?, label?, role? }`
  with `role` `'button'` (default) or `'link'`. A link answers Enter, not Space; Cmd/Ctrl/Shift-click and
  middle-click open a new tab. The svg gets `tabindex="-1"` only for buttons. `go()` keeps the pick attributes,
  fresh names and focus on blocks across redraws. Part A's behaviour is unchanged.
- `src/lib/map-ui.ts`: `mountCourseMap()` reads the embedded JSON, draws in the first `watchProgress` callback,
  fixes the viewBox from `fullStore`, turns on links from 640px (`matchMedia`, re-checked on change), and on each
  later callback replaces step 0 and calls `go(0)`, skipping updates that change no height or kind.
- `src/components/course/CourseMap.astro` (new): the card, legend, caption, the JSON and the stage svg.
- `src/pages/courses.astro`: renders `CourseMap` between the header and the panels.

## Tests

- **Unit:** `mapScene` with no progress (41 flat neutral blocks), with one lesson done in a module (course kind,
  height from the fraction), a finished module (height 1), empty tile 9 for 8-module courses, ids and names;
  `setPickable` link role is covered end to end.
- **Existing checks extended:** the palette tests include the five new kinds; the tile-number, floor-label and
  arrow tests run on `mapScene` for an empty and a full store (all 41 modules finished), so no block ever covers a
  face number.
- **End to end** (`tests/e2e/map.spec.ts`): with seeded progress, block heights follow the store; a link's name;
  keyboard Tab to a block and Enter opens `/<course>/#module-…`; picture-only at 375 wide (no links, `role="img"`);
  a change in another tab (or a dispatched progress event) raises a block; axe with the map on screen; hidden
  without JavaScript (`nojs.spec.ts`).
- **Visual:** the `courses` screenshot and style baselines change on purpose (the new card) and are re-recorded by
  name after review; a new `map` screenshot of the card with seeded progress on all four projects. No other page's
  baseline may move.

## Build order

1. Course kinds and palette tests; `mapScene` and its unit tests; stage checks run on the map.
2. `setPickable` link role; `CourseMap.astro`; `/courses/` renders it; end-to-end tests.
3. Baselines: review the `courses` diff, re-record `courses` and record `map`; `npm run verify`; browser check at
   1440 and 375 in both themes; CLAUDE.md updated (Layout, Pages → All courses, stage kinds).
