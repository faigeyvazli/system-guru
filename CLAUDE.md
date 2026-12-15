# Postgres Guru

A static website that teaches advanced PostgreSQL (internals, MVCC, indexes, planner, WAL, locking, scaling).
Every lesson is an **animated isometric stage** plus a step-by-step description, a tuple/row inspector and
the SQL for each step.

## Stack

- Astro 7 (static output), TypeScript strict, no UI framework. Client JS is plain TS bundled by Astro.
- No CSS framework: tokens in `src/styles/global.css`, stage colours in `src/styles/iso.css`.
- Fonts: IBM Plex Sans (text) + JetBrains Mono (code, labels, numbers) from Google Fonts.

## Commands

```bash
npm run dev      # http://localhost:4321
npm run build    # static site into dist/
npm run check    # astro check (types + .astro diagnostics) — run before calling work done
```

## Layout

```
src/
  lib/iso/types.ts      Scene / Floor / Step / Block / Link / InspectorRow — the lesson data model
  lib/iso/stage.ts      IsoStage: SVG isometric renderer, diffs steps by block id, WAAPI tweens
  lib/iso/player.ts     Wires a [data-player] element: step text, SQL, inspector, prev/next/play, hash, keys
  lib/sql.ts            Tiny SQL highlighter (build time and browser)
  lessons/types.ts      Lesson and Module types
  lessons/modules.ts    The eight modules, in reading order; the lessons page shows a module once it has a lesson
  lessons/helpers.ts    slot / tup / pillar / row helpers for lesson files
  lessons/index.ts      Lesson registry, in reading order
  lessons/<slug>.ts     One file per lesson (data only)
  components/           LessonPlayer (full lesson UI), HeroStage + hero-scene.ts (looping home visual), Icon
  pages/index.astro     Home: hero, how a lesson works, a link to the lessons page
  pages/lessons/index.astro   Lessons page: every module and lesson in reading order, with saved progress
  pages/lessons/[slug].astro  Lesson page, generated from the registry
```

## How the stage works

- A `Scene` is a floor (`cols × rows` tiles, numbered 1..n) and ordered `steps`.
- Each step is a **complete snapshot** of the blocks on stage. Never describe motion; describe state.
  The stage diffs consecutive steps by `Block.id`: new ids drop in, missing ids sink out,
  moved ids glide, a changed `kind` recolours with a small hop.
- Keep a block's `id` stable for the same physical thing (a tuple at line pointer 1 is `t1` for the
  whole lesson) so it changes in place instead of being replaced.
- Blocks shorter than 1 unit print their label flat on the top face (keep it ≤ 4 chars, e.g. a value).
  Tall blocks (pillars, `h ≥ 1`) get an upright label above.
- In this projection, tiles with equal `x − y` stack vertically on screen; avoid putting something
  important directly behind a block on that diagonal. A single row of slots never occludes.
- `Link` kinds: `ctid` (amber, a tuple chain), `points` (sky, pointer/redirect), `sees` (sky, dashed and
  flowing, which version a snapshot sees).
- `kind` sets colour; the palette lives in `src/styles/iso.css` and default legend words in
  `src/lib/iso/labels.ts`. A new kind needs the `BlockKind` union, three shades plus a `.swatch` in `iso.css`,
  and a word in `KIND_LABEL`. A lesson can override the legend with `scene.legend`.
- A scene can have several floors (`scene.floors`, e.g. a heap page and its TOAST table). Keep floors apart
  in y by at least 2 so blocks on the front floor do not cover the back one.
- The table under the stage is per lesson: `scene.inspector.columns` plus `rows` on each step
  (`cells` in column order and a `state` for the pill).
- Shared lesson helpers (`slot`, `tup`, `pillar`, `row`) live in `src/lessons/helpers.ts`.

## Writing lessons

The curriculum (8 modules, 35 lessons) is planned in `docs/curriculum.md`. Update its Status column when a
lesson goes live. Use the project skill `/new-lesson` (`.claude/skills/new-lesson/SKILL.md`), which holds a
template.

**Advanced topics, plain language.** The reader writes SQL every day but has never looked inside PostgreSQL.

- Titles: a plain question or statement first ("Why UPDATE writes a new row"), the technical term second
  (in the summary or the first step).
- Define every term the first time it appears, in the same sentence. At most one new term per step.
- Short sentences, everyday words, active voice. Say "PostgreSQL writes", not "a write is performed".
- Analogies only when they are accurate ("the WAL is a diary written before the work").
- Concrete numbers over adjectives: "8 KB", "about 2 KB", "200 million", not "large" or "many".
- Content must be technically exact. Check every claim against the PostgreSQL docs or source. Note that
  /docs/current/ is the newest major version; check version-specific pages for the range you claim
  (`src/backend/access/heap/README.HOT` etc.) and list the sources in `further`. When a number depends on
  the version or on settings, say so or leave it out.
- State the PostgreSQL versions it was checked against (`versions`).
- 6 to 10 steps. Each step: a title that names the thing, 1–2 short paragraphs (`<p>`, `<code>`, `<em>` only,
  60–110 words), one SQL snippet a reader can paste into psql, and the inspector rows for that state.
- No hype words ("powerful", "seamless", "unlock", "dive into", "under the hood"), no exclamation marks.

## Design rules

The two design skills in `.claude/skills/` are the reference:

- `ui-ux-pro-max` — UX checklist (contrast ≥ 4.5:1, 44px targets, visible focus, reduced motion, no
  horizontal scroll) and searchable palettes/fonts in `data/*.csv`. Its Python search script is
  third-party code: read it before running it.
- `design-taste-frontend` (taste skill) — anti-template taste rules. It targets company landing pages
  (photos, one section per screen, a finish gate). For this site apply its principles, not its page
  plan: no violet/lavender, equal left/right edges, one button pair, every control answers hover and
  press, nothing fades in on scroll, anything looping over 5 s has a pause button, reduced motion rests.

Project-specific:

- Dark-first. Use the tokens in `global.css`; no raw hex in components except stage colours in `iso.css`.
- Sharp radius (3–6px). Mono for labels, kickers, numbers and code.
- Motion means something: it shows a state change in the database. No decorative motion elsewhere.
- Autoplay only while on screen, never under `prefers-reduced-motion`, always with a pause control.
- Verify UI changes in the browser at 1440 and 375 wide before calling them done.
