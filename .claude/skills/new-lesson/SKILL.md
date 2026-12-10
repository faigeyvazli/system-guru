---
name: new-lesson
description: Create a new Postgres Guru lesson — an animated isometric scene with step-by-step text, SQL and an inspector table. Use when the user asks to add, write or draft a lesson.
---

# New lesson

A lesson is one data file. The renderer, player and page already exist; you write state, not animation.

## 1. Pick the slug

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
  matches (`live`, `new`, `dead`, `txn`...). If you need a new kind, add it to the union, give it three
  shades (top, left, right) in `src/styles/iso.css`, a `.swatch` rule, and a legend entry.
- Give every physical thing one stable `id` for the whole lesson.
- Put actors (sessions, backends, the checkpointer) as tall pillars off the floor, behind it (negative y).
- Use links for relations: `ctid` (chains), `points` (pointers), `sees` (visibility).

## 4. Write the steps

Start from this template (`src/lessons/<slug>.ts`):

```ts
import type { Block, TupleRow } from '@/lib/iso/types';
import type { Lesson } from './types';

// One stable id per physical thing; a row of slots never hides one block behind another.
const slot = (n: number) => ({ x: n - 1 + 0.14, y: 0.14 });
const tup = (id: string, n: number, kind: Block['kind'], label: string, focus = false): Block => ({
  id, ...slot(n), kind, label, focus,
});
// Actors stand behind the floor (negative y) as tall pillars with an upright label.
const session = (id: string, x: number, label: string, focus = false): Block => ({
  id, x, y: -1.7, w: 0.56, d: 0.56, h: 1.4, kind: 'txn', label, focus,
});
const row = (ctid: string, xmin: string, xmax: string, data: string, state: TupleRow['state']): TupleRow => ({
  ctid, xmin, xmax, data, state,
});

export const lesson: Lesson = {
  slug: 'example-slug',
  title: 'Names the mechanism in a few words',
  summary: 'One sentence: what the reader will watch happen.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 18',
  prerequisites: ['...'],
  scene: {
    cols: 8,
    rows: 1,
    floorLabel: 'table · page 0',
    steps: [
      {
        title: 'Starting state',
        body: `<p>...</p>`,
        sql: `SELECT ctid, xmin, xmax, * FROM t;`,
        blocks: [tup('t1', 1, 'live', '100')],
        tuples: [row('(0,1)', '740', '0', 'id=1 v=100', 'live')],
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
- `tuples`: inspector rows for the same state (`state` drives the pill colour).

6 to 10 steps. The first step shows the starting state; the last shows the consequence the reader
should remember. Write 3–5 `takeaways` and 2–4 `further` links.

## 5. Register and check

1. Import the lesson in `src/lessons/index.ts` and add it to `lessons` in reading order.
2. `npm run check` — zero errors.
3. `npm run dev`, open `/lessons/<slug>/`, step through every step at 1440×900 and 375×812:
   nothing overlaps, every label is readable, no horizontal scroll, arrow keys and play/pause work.
4. Report what you checked and which facts you could not verify.
