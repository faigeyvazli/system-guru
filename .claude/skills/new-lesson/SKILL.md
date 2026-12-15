---
name: new-lesson
description: Create a new Postgres Guru lesson — an animated isometric scene with step-by-step text, SQL and an inspector table. Use when the user asks to add, write or draft a lesson.
---

# New lesson

A lesson is one data file. The renderer, player and page already exist; you write state, not animation.

## 1. Pick the slug

Take the title and module from `docs/curriculum.md`.

Short, kebab-case, names the topic (`mvcc-tuple-versions`, `btree-page-splits`). Lessons are listed in
the order of the `lessons` array in `src/lessons/index.ts`; ask the user where it goes if that is unclear.

## 2. Get the facts right before drawing anything

- Write down the mechanism in 5–10 bullet points, each tied to a source: PostgreSQL docs
  (https://www.postgresql.org/docs/current/) or a README / file in `postgres/postgres`.
- Note which versions it holds for (features like `pg_current_xact_id()` are 13+).
- If a detail is version-dependent or you are unsure, say so in the step text or leave it out.

## 3. Design the stage

- Choose the floor: what one tile means (a line pointer, a B-tree item, a WAL record, a buffer).
  A single row (`rows: 1`) never hides one block behind another; use a grid only when position on
  both axes means something.
- Choose block kinds from `BlockKind` in `src/lib/iso/types.ts`. Reuse existing colours where the meaning
  matches (`live`, `new`, `dead`, `txn`...). A new kind needs the `BlockKind` union, four
  `--kind-<kind>-top|left|right|on` variables and one `:is(.iso-block, .swatch)[data-kind=…]` rule in
  `src/styles/iso.css`, and a word in `KIND_LABEL` (`src/lib/iso/labels.ts`). Each variable is a
  `light-dark()` pair, so a new kind needs light and dark values and must pass `npm test` (palette rules).
- Flat labels (blocks shorter than 1 unit) shrink to fit the top face; `npm test` fails below 10px, about
  4 characters on a default block. Widen the block when a label must be longer.
- Give every physical thing one stable `id` for the whole lesson.
- Put actors (sessions, backends, the checkpointer) as tall pillars off the floor, behind it (negative y).
- Use links for relations: `ctid` (chains), `points` (pointers), `sees` (visibility).

## 4. Write the steps

Start from this template (`src/lessons/<slug>.ts`):

```ts
import { pillar, row, tup } from './helpers';
import type { Lesson } from './types';

// tup(id, tile, kind, label, { focus, x0, y0 }) puts a block on a tile; keep one id per physical thing.
// pillar(id, x, y, label, { kind, h, focus }) is an actor standing behind the floor (negative y).
// row(cells, state, pillLabel?) is one inspector row; cells follow scene.inspector.columns.

export const lesson: Lesson = {
  slug: 'example-slug',
  module: 'disk', // an id from src/lessons/modules.ts
  title: 'A plain question or statement',
  summary: 'One sentence: what the reader will watch happen, then the technical term.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 18',
  prerequisites: ['...'],
  scene: {
    cols: 8,
    rows: 1,
    floorLabel: 'table · page 0',
    legend: [{ kind: 'live', label: 'visible' }], // optional; defaults to every kind used
    inspector: { title: 'Row versions', hint: 'from <code>...</code>', columns: ['ctid', 'xmin', 'xmax', 'data'] },
    steps: [
      {
        title: 'Starting state',
        body: `<p>...</p>`,
        sql: `SELECT ctid, xmin, xmax, * FROM t;`,
        blocks: [tup('t1', 1, 'live', '100'), pillar('txA', 2.2, -1.7, 'A · 741')],
        rows: [row(['(0,1)', '740', '0', 'id=1 v=100'], 'live')],
      },
      // ...one object per step, each a full snapshot of the stage
    ],
  },
  takeaways: ['...'],
  further: [{ label: '...', href: 'https://www.postgresql.org/docs/current/...' }],
};
```

Per step:

- `title`: names the thing that happens ("COMMIT moves nothing"), ≤ 6 words.
- `body`: 1–2 `<p>`; 60–110 words total; `<code>` for identifiers, `<em>` for the one new term.
- `sql`: what a reader would run in psql for this state; `--` comments for results.
- `blocks`: the full stage state (not a delta).
- `rows`: inspector rows for the same state (`state` drives the pill colour, the optional third argument its text).

6 to 10 steps. The first step shows the starting state; the last shows the consequence the reader
should remember. Write 3–5 `takeaways` and 2–4 `further` links.

## 5. Register and check

1. Import the lesson in `src/lessons/index.ts`, add it to `lessons` in reading order, and set its Status to
   `live` in `docs/curriculum.md`.
   The lesson then appears in search (`/search.json`), the Course drawer, the lessons page and the home
   module grid on its own. An entry in `prerequisites` links to another lesson when its text equals that
   lesson's title exactly, so write it that way where possible.
2. `npm run check` — zero errors. `npm test` — the lesson checker passes (step count, unique ids, links,
   inspector cells, label fit, curriculum/registry match).
3. `npm run dev`, open `/lessons/<slug>/`, step through every step at 1440×900 and 375×812:
   nothing overlaps, every label is readable, no horizontal scroll, arrow keys and play/pause work.
4. `npm run verify`. A new lesson changes the `lessons` snapshot (titles and summaries) and the `home`
   snapshot (lesson and module counts), so those tests are expected to fail. Review the diff, re-record
   only those two with `npx playwright test -g "same: (home|lessons)$" --update-snapshots`, run
   `npm run verify` again, and name both snapshots in the commit message. Any other diff is a bug: fix it,
   never re-record it. Editing an existing lesson can also change `lesson` and the `stage` snapshots
   (see "Visual regression tests" in `CLAUDE.md`).
5. Report what you checked and which facts you could not verify.
