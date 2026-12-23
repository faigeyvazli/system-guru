# System Guru

A static website of courses on how the systems behind an app work inside. Course 01 teaches advanced PostgreSQL
(internals, MVCC, indexes, planner, WAL, locking, scaling); course 02 covers messaging (brokers,
queues and logs, pub-sub, delivery guarantees, orchestration, real-time updates), checked against Kafka and
RabbitMQ; course 03 (Redis inside) covers how Redis stores, expires, persists, replicates and shards keys, checked against
Redis 7.2 to 8.10; course 04 (Containers and Kubernetes) covers containers, the control plane, workloads, health,
resources, networking, storage and operations, checked against Kubernetes 1.33 to 1.37; course 05 (Metrics, logs and
traces) covers metrics in Prometheus, latency, logs, traces, OpenTelemetry and alerting, checked against Prometheus 3.5
to 3.16 and OpenTelemetry. Every lesson is an **animated isometric stage** plus a step-by-step description, a row inspector and
the SQL or command for each step. The site's name and storage prefix live in `src/site.ts` (it was Postgres Guru;
theme and progress saved under the old `postgres-guru:` keys move over on first read).

## Stack

- Astro 7 (static output), TypeScript strict, no UI framework. Client JS is plain TS bundled by Astro.
- No CSS framework. Semantic tokens (`--bg`, `--text`, `--accent`, type scale, radius, motion) live in
  `src/styles/tokens.css`; reset, elements, utilities, buttons and links in `src/styles/base.css`; stage
  colours as `--stage-*` and `--kind-<kind>-top|left|right|on` variables in `src/styles/iso.css`.
- Every colour is a `light-dark(<light>, <dark>)` pair. A colour with alpha uses
  `color-mix(in srgb, var(--token) N%, transparent)` on a token; never raw hex or channel variables.
- Colours use CSS `light-dark()`, so the site needs Chrome 123+, Safari 17.5+, Firefox 120+.
- Spacing uses `--space-1 … --space-11` (4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96 px).
- Fonts: IBM Plex Sans (text) + JetBrains Mono (code, labels, numbers), self-hosted through Astro's fonts API
  in `astro.config.mjs`. Astro defines `--font-sans` and `--font-mono`.

## Commands

```bash
npm run dev       # http://localhost:4321
npm run build     # static site into dist/
npm run check     # astro check (types + .astro diagnostics)
npm test          # unit tests (Vitest): lesson-data checker, palette rules, theme, progress, course, search, progress map
npm run test:e2e  # Playwright: screenshots, computed styles, stage, accessibility, keys (builds first)
npm run format    # Prettier, writes files
npm run verify    # check + Prettier check + unit + end-to-end; must pass before calling work done
```

A fresh clone needs Playwright's browser once, before `npm run test:e2e` or `npm run verify`:
`npx playwright install chromium`.

Publishing: `.github/workflows/pages.yml` builds and deploys to GitHub Pages on every push to `main`
(https://faigeyvazli.github.io/system-guru/). It sets `SITE_URL` and `BASE_PATH` from the Pages settings;
`astro.config.mjs` reads them for `site` and `base`. Locally both are unset: the site runs at `/` and `site` stays
the `*.example` placeholder, so pages get no canonical link. Because the site may live in a subfolder, every
internal link and fetch goes through `withBase()` (or `courseHref` / `lessonHref`) in `src/courses/paths.ts`;
never write a root-relative `/…` path. The `pages-preview` configuration in `.claude/launch.json` builds and
serves the `/system-guru/` version at http://localhost:4323/system-guru/.

## Layout

```
src/
  lib/iso/types.ts      Scene / Floor / Step / Block / Link / InspectorRow — the lesson data model
  lib/iso/stage.ts      IsoStage: SVG isometric renderer, diffs steps by block id, WAAPI tweens; flat label sizing
  site.ts               SITE: name, wordmark, localStorage prefix (and the legacy one migrated from)
  lib/iso/player.ts     Wires a [data-player] element: step text, code, inspector, prev/next/play, hash, keys
                        (ignores arrow keys while a <dialog> is open or the code panel has focus; marks every [data-goto]: step list, step bar)
  lib/iso/labels.ts     Default legend words per block kind (KIND_LABEL)
  lib/iso/question.ts   Lesson-question helpers: questionSteps, placeOf / blockName (how a block is named),
                        answerHtml, feedbackHtml, and questionProblems (every rule `npm test` enforces)
  lib/iso/whatif.ts     What-if switches: stepsFor, changedSteps, changedWords, whatIfProblems
  lib/quiz.ts           Answers in localStorage ("<course>/<slug>" → step → right), scoreOf, scoreWords, quizOf,
                        clearAnswers, watchQuiz
  lib/sql.ts            Tiny SQL highlighter (build time and browser)
  lib/code.ts           highlightCode by language (sql, shell), the code panel's label and copy noun
  lib/progress.ts       Reading progress in localStorage, keyed "<course>/<slug>"; migrates Postgres Guru's v1 store
  lib/progress-ui.ts    mountProgressMarks: writes saved progress into the DOM (course page, drawer)
  lib/mark-ui.ts        mountMarkToggles: the "mark as completed" buttons ([data-mark])
  lib/course.ts         courseGroups, lessonStatus, statusCounts, moduleProgress (pure course logic)
  lib/search.ts         buildSearchIndex(courses), searchLessons (ranked title > summary > step title > module),
                        groupByCourse, highlight, snippet
  lib/map.ts            The progress map's pure scene builder: mapCourses(liveCourses) (compact modules, built at build
                        time), mapScene(data, store), names, hrefs, summary
  lib/map-ui.ts         mountCourseMap(): draws the map with IsoStage, links, live updates
  lib/theme.ts          Saved theme choice (localStorage), data-theme, theme-color; the boot script in <head> uses it
  lib/continue.ts       Which lesson a "Continue lesson N" button opens
  lib/practice.ts       The reader's marks on interview situations ("<course>/<slug>" → got | again), counts, words
  practice/             types.ts (Situation, PracticeSet), check.ts (situationProblems), index.ts (practiceSets),
                        <course>/ (index.ts: list order; one file per situation, data only); every course has 12
  courses/types.ts      Course (with `brand`, the header wordmark's word), Lesson, Module (with `planned` lesson
                        titles), CourseId, CodeLang
  courses/index.ts      courses (home order), courseById, liveCourses, allLessons()
  courses/paths.ts      courseHref, lessonHref, practiceHref, progressKey (no data imports, safe for browser scripts)
  courses/helpers.ts    slot / tup / pillar / row helpers for lesson files
  courses/postgres/     index.ts (the Course), modules.ts (nine modules), lessons.ts (registry, reading order),
                        <slug>.ts (one file per lesson, data only)
  courses/messaging/    index.ts (the Course, codeLang shell), modules.ts (eight modules), lessons.ts (ORDER of
                        slugs; picks up every <slug>.ts with import.meta.glob), kinds.ts (M: messaging names for
                        stage colours, legend()), <slug>.ts (one file per lesson)
  courses/redis/        index.ts (the Course, codeLang shell), modules.ts (eight modules), lessons.ts (ORDER of slugs;
                        picks up every <slug>.ts), kinds.ts (R: Redis names for stage colours, legend()), <slug>.ts
  courses/kubernetes/   index.ts, modules.ts, lessons.ts (ORDER of slugs), kinds.ts (K: Kubernetes names for stage
                        colours, legend()), <slug>.ts
  courses/observability/   index.ts, modules.ts, lessons.ts (ORDER of slugs), kinds.ts (O: Observability names for
                        stage colours, legend()), <slug>.ts
  layouts/Base.astro    The HTML shell every page uses
  components/layout/    SiteHeader (with the Courses menu), SiteFooter (site map)
  components/ui/        Icon, PlayButton, ThemeToggle (header button, aria-pressed = dark),
                        SearchDialog (⌘K / Ctrl K combobox; mounted once in Base), MarkToggle
  components/home/      HeroStage + hero-scene.ts (the looping home visual: a heap page and a Kafka partition),
                        ContinueCard, CourseStrip (the short course list), LessonAnatomy (a real lesson step, its four parts numbered)
  components/lesson/    LessonPlayer (stage + step text), Inspector, CodeBlock (code panel; its own script copies), StepList,
                        LessonHeader (crumbs, Course button, meta, prerequisites), CourseDrawer, LessonEnd (finish panel, score),
                        StaticQuestion (a question printed for the no-JS step list), WhatIfSwitch (the what-if switch row)
  components/practice/  Evidence (what the interviewer shows: a labelled, scrolling pre)
  components/course/    CourseMap (the progress map card on /courses/), CoursePanels (one wide panel per course, on /courses/), LessonRow, JumpBar (module outline / sticky number row), StatusFilter (chips + empty state),
                        CourseOutline (compact modules and lessons; used by the course drawer only)
  styles/               tokens.css, base.css, iso.css
  pages/index.astro     Home: hero, continue card, short course list, how a lesson works
  pages/courses.astro   All courses: header with totals, one panel per course
  pages/[course]/index.astro  Course page: live = jump bar, status filter, every module and lesson with saved
                              progress; planned = every module and its planned lessons
  pages/[course]/[slug].astro Lesson page, generated from every live course
  pages/practice/       index.astro (how to use it, courses), [course]/index.astro (list, filter),
                        [course]/[slug].astro (one situation)
  pages/search.json.ts  Static search index, fetched the first time the dialog opens
  pages/404.astro       Not-found page: a still stage (a reader pointing at a dead row labelled 404), a guess at the
                        lesson the address meant (its last segment against search.json, so old /lessons/<slug>/
                        links find /postgres/<slug>/), search, all courses, and a card per course
tests/
  unit/                 Vitest: SQL and shell highlighters, progress, continue, theme, flat label size, lesson-data
                        checker (per course, against docs/curricula), palette rules (palette.test.ts, maths in color.ts), the progress
                        map's scene builder (map.test.ts), the what-if checker (whatif.test.ts)
  e2e/                  Playwright: visual (screenshots), styles (computed-style JSON), stage states,
                        a11y (axe + keys), theme, header (14 widths), search, home, course-page, drawer,
                        lesson-page, progress, questions, map (map.spec.ts), what-if (whatif.spec.ts); helpers.ts; fixtures.ts (seedProgress, seedLegacyProgress);
                        baselines in __screenshots__/<project>/
```

## Pages

- **URLs:** `/` home, `/courses/` all courses, `/<course>/` course page, `/<course>/<slug>/` lesson. Course ids: `postgres`, `messaging`, `redis`, `kubernetes`, `observability`.
  Build every link with `courseHref` / `lessonHref`, never a literal path.
- **Home:** hero (headline, lede, Start or Continue button, the lesson and course count, and a looping stage with a
  pause button: steps 1–4 change a PostgreSQL heap page, 5–8 a Kafka partition); the continue card, shown only when
  progress is saved (course, lesson, step reached, resume button; it picks across every course); the course list
  (`#courses`, `CourseStrip`: one compact card per course with its number, title, lesson and module counts and saved
  progress, and an "All courses" link to `/courses/`; five across, then three, two and one as the screen narrows);
  "How a lesson is built" (`#how`): step 2 of "Why UPDATE
  writes a new row" drawn still by the same player, with the lesson page's own CodeBlock and Inspector, the four
  parts numbered and explained below (in numbered order in one column below 1024px).
- **All courses (`/courses/`):** a header (kicker, title, lede, totals: courses, lessons, modules, hours), the
  progress map (`CourseMap`) and one
  wide panel per course (`CoursePanels`): title link, summary, lesson / module / hour counts, what it is checked
  against, saved progress with a decorative `aria-hidden` bar, and every module as a link to its section, read down
  the first column then the second; one column below 1024px. Every "All courses" link (header menu, footer, search,
  404, continue card fallback) points here, and the header's Courses button is marked on this page.
- **Progress map (on `/courses/`, between the header and the panels):** a card with a legend (one entry per course,
  and a grey "none yet"), an `IsoStage` and a caption. One block per module of every live course
  (`mapCourses(liveCourses)`), on a floor of 9 columns: a block's column is its module number, its row is its
  course; it is coloured by course and as tall as the share of that module's lessons the reader has finished.
  Built by `lib/map.ts` from a compact list embedded as JSON (lesson data never reaches the browser), mounted by
  `lib/map-ui.ts`, which fixes the viewBox to the "everything finished" frame so the map never moves. From 640px
  each block is a link to `/<course>/#module-NN` (stage pick mode, `role: 'link'`); below 640px it is a picture with
  a text summary. When progress changes the map replaces its single step and redraws: heights change at once (the stage
  tweens moves, not heights), a module that becomes started recolours with the stage's hop, and updates that change
  nothing are skipped. Hidden without JavaScript (`[data-map]` in
  Base.astro). `tests/e2e/map.spec.ts` covers it.
- **Course (live):** an overview header (summary, lessons / modules / hours, what it is checked against) beside a
  progress card ("2 of 47 done · 1 in progress", a bar, and one button: Start lesson 1, or Continue / Start lesson
  N with its title, from `pickContinue` over this course). Below it, from 1024px, a sticky side outline of modules
  (`JumpBar`: number, title, "done/total" drawn with CSS so each link's name stays "Module NN <title>"), marking the
  module in view and dimming (`aria-disabled`) modules the filter hid; below 1024px the same nav is the sticky row of
  numbers. Status filter chips (`aria-pressed`) with counts and an empty state with "Show all"; every module and its
  lessons (one-line summaries, two on phones); "Reset progress" clears this course only, answers included. The filter
  is not stored. A lesson with questions shows its score ("1/2 right", spoken "1 of 2 questions right") beside the
  status mark once an answer is saved; the rows share their columns once any score shows.
- **Course (planned):** for a course with `status: 'planned'` (none today; a new course starts here): header ("Course NN · In
  preparation"), the docs, every module with its planned lesson titles from `Module.planned`, numbered across the
  course. No filter or jump bar.
- **Lesson:** a compact header so the stage starts on the first screen: crumbs (Course short name / Module / Lesson)
  and the Course button that opens the drawer (an icon button below 640px, still named "Course"), the title, the
  summary, and one meta row: minutes · versions · "Completed", and the prerequisites disclosure, which opens as a
  small panel; its entries link to a lesson when their text equals its title. Then the player: a step bar across
  both columns (`nav "Steps"`, one 44px-tall segment per step, `data-goto` so the player marks done / current and
  steps in place; the step's title shows on hover and focus; hidden below 640px and without JavaScript), the stage
  and inspector, and the step text, code, controls and the step list folded in a `<details>` ("All N steps") at
  every width. Then the finish panel: what to keep beside the sources, a large "Next · Lesson N" card (after the
  last lesson, "End of the course" back to the course page), the previous lesson as a small link, and this module's
  progress; when the lesson has questions and one is answered, a score line ("3 of 4 right · 1 skipped") and a
  "Try again" button that clears this lesson's answers and opens step 1. "Continue" buttons on course and lesson pages stay in that course (`Base` gets `course`); elsewhere they
  span every course. Below 1024px the prev / play / next controls stay pinned to the bottom of the screen; focus
  scrolls clear of that bar.
- **Lesson questions:** next to the step text, the player asks a question before a step plays (see "How the stage
  works"). Next, → or autoplay into a step with `ask` shows a panel in the step text's place: kicker, prompt, answer
  buttons (choose) or a hint to click a block on the stage (pick), and "Show me". An answer plays the step with a
  feedback line above it ("Right." or "Not quite: <answer>." plus the explanation) that stays until the reader leaves
  the step. Show me, Next while asking, → and the play timer play the step with no answer and no line; Play skips
  too, then plays on. Prev, the step bar, the step list, `#step-N` links and Esc leave without answering. Focus
  moves to the prompt (choose), to the stage svg (pick, fine pointers; tabindex -1, labelled by the prompt) or to the
  prompt (pick, coarse pointers); when a question closes unanswered it goes to Next (Prev on the last step), after an
  answer to the feedback line. Every question UI is built by script only when asked (a `<template data-question-tpl>`
  in `LessonPlayer.astro` plus JS), so a page with no saved answers renders as before and no baseline moves; keep it
  so. No questions without a slug (home page).
- **What-if switches:** a lesson with `scene.whatIf` shows a switch row above the stage (`WhatIfSwitch`: the label, two
  `aria-pressed` buttons for the values, "Changes steps …"). A flip stays on the step and redraws it in place
  (`IsoStage.go`); the pressed button is inert and focus stays on the button pressed. Step bar segments of replaced
  steps get a notch, and the kicker reads "What if <label> = <value>"; the kicker and notches use `--warn` (amber).
  Step names follow the version on stage (`nameSteps`). A question is never asked on the other value (an open one
  closes); a flip on a replaced step removes an answer's feedback line, on a shared step it stays. Not saved;
  `#step-N` and a hashchange return to the lesson's own value, and progress is unchanged. Hidden without JavaScript,
  where one printed line names the other value's steps. `tests/e2e/whatif.spec.ts` covers it.
- **Lesson on mobile, visual vs DOM order:** below 1024px the screen reads stage, step text, inspector, step list,
  controls. The DOM keeps the desktop grouping (`.player__visual`: stage, inspector; `.player__text`: step text
  and SQL, controls, step list), because the desktop layout is two columns of exactly those groups. Below 1024px
  both groups become `display: contents` and CSS `order` interleaves them, with the controls last so
  `position: sticky; bottom: 0` keeps them on screen while the player is. Tab order follows the DOM, not the
  screen; keep each group's own order sensible when adding to it.
- **Practice (`/practice/`, `/practice/<course>/`, `/practice/<course>/<slug>/`):** interview situations. The reader
  reads a story and its evidence, answers aloud, then "Show the answer" reveals what a strong answer covers (points to
  tick, not saved), the model answer, the code that proves it, a weak answer, follow-ups, lessons and sources, and
  marks it "Got it" or "Review again" (pressing the same button again clears it). Marks are separate from reading
  progress: "Reset progress" leaves them. Focus moves to the answer's first heading when it opens. A course gets pages
  once it has a set in `practiceSets`; until then `/practice/` lists it as "In preparation". Linked from the header,
  the footer and the course page. Search does not cover situations. Without JavaScript the answer is printed and
  `[data-practice-js]` controls are hidden (Base.astro). `tests/e2e/practice.spec.ts` covers it.
- **Header:** wordmark from `SITE` ("systemguru"); on a course's own pages (course page and lessons) it names the
  course from `Course.brand` ("postgresguru", "redisguru") and the cube takes the technology's colours
  (`--brand-<id>-top|left|right` in `tokens.css`), still linking home. A Courses menu (a disclosure button: each course with "N of M done" and a link to
  all courses; the page's course is `aria-current`, and the button is underlined on course and lesson pages; Esc,
  an outside click or focus leaving close it; without JavaScript a plain Courses link in `<noscript>`), Practice
  (marked on its pages), search, theme, and the Start / Continue button (`ContinueWords`): it names the course and the lesson it
  opens, "Start PostgreSQL | Lesson 1" or "Continue Messaging | Lesson 19". Steps down to stay on one line with the
  longest course name: at ≤ 1100px the button drops the lesson; at ≤ 1024px search becomes an
  icon; at ≤ 860px no Practice; at ≤ 700px no wordmark (the cube stays); at ≤ 640px no Courses menu, and the button stacks a small
  "CONTINUE" above the course.
- **Footer:** a site map: wordmark and one line on the site; Courses (each course), Learn (How a lesson works, All
  courses, Interview practice, Search lessons), Sources (every course's docs, once each); a base line on how lessons are checked and
  that progress stays in this browser. Its "Search lessons" button repeats the header's, so tests find the header
  one through `getByRole('banner')`.
- **Mark as completed:** `MarkToggle` (text or icon) on the lesson header, the finish panel, every lesson row and
  every module head; `mark-ui.ts` wires all `[data-mark]` buttons on a page and keeps them in step with saved
  progress, and a polite `#mark-status` line (Base.astro) says what a click did. `markDone(items, done)` in
  `progress.ts` writes once for a whole module; a lesson marked without being opened is stored with `marked: true`
  and forgotten again on undo, one you opened keeps its place. Hidden without JavaScript.
- **Search:** ⌘K / Ctrl K or the header bar (field-like, 212–264px; an icon at ≤ 1024px) opens the dialog on every
  page, including 404. It indexes every live course. Empty field: the lesson in progress (`pickContinue` over the
  page's order) as a "Continue" group, then one group per course with its modules. Results: one group per course,
  the best-ranked course first (`groupByCourse`), matched words in `<mark>` (`highlight`), summary matches shown as a
  snippet (`snippet`); all built with the DOM, never innerHTML. The listbox holds `role="group"` sections labelled by
  their heading. Key hints and an "esc" key show on fine pointers above 640px; touch and narrow screens get an X.
  "esc" and the header's ⌘K are drawn with `content: … / ''` so the buttons' names stay "Close search" and
  "Search lessons" (axe label-in-name).

## How the stage works

- A `Scene` is a floor (`cols × rows` tiles, numbered 1..n) and ordered `steps`.
- Each step is a **complete snapshot** of the blocks on stage. Never describe motion; describe state.
  The stage diffs consecutive steps by `Block.id`: new ids drop in, missing ids sink out,
  moved ids glide, a changed `kind` recolours with a small hop.
- Keep a block's `id` stable for the same physical thing (a tuple at line pointer 1 is `t1` for the
  whole lesson) so it changes in place instead of being replaced.
- Blocks shorter than 1 unit print their label flat on the top face (e.g. a value). The stage shrinks a
  flat label to fit its top face, and `npm test` fails if a label would drop below 10px, which is about
  4 characters on a default block. Widen the block when a label must be longer.
  Tall blocks (pillars, `h ≥ 1`) get an upright label above.
- In this projection, tiles with equal `x − y` stack vertically on screen; avoid putting something
  important directly behind a block on that diagonal. A single row of slots never occludes.
- `Link` kinds: `ctid` (amber, a tuple chain), `points` (sky, pointer/redirect), `sees` (sky, dashed and
  flowing, which version a snapshot sees).
- Block labels are drawn in their own layer above every block and arrow (`.iso-labels`, moving with their
  block), so nothing covers one. Arrows are trimmed to start and end outside the flat labels at their ends, and an
  arrow whose ends are roughly one above the other bows to the right instead of arching up (`linkCurve` in
  `stage.ts`). `npm test` (`arrows.test.ts`) fails if an arrow runs over the label it starts or ends at.
- A step's `ask` (a `Question`: `choose` with 2–4 options, or `pick` a block) belongs to the step it leads into: it is
  asked while step n-1 is on stage, so a pick's answer is a block id of the previous step. `IsoStage.setPickable(on, { onPick(id, event), name, labelledBy, label, role })` makes every block a button (and the svg a labelled `group`); a block is named "Block
  <label> on tile <n>" (or "on column c, row r", plus " of <floor>" on multi-floor scenes; `blockName`), never by kind or state, so the name cannot give the answer away.
  `role: 'link'` (the progress map) makes the blocks links: Enter picks (not Space), Cmd/Ctrl/Shift-click and
  middle-click (`auxclick`) pass the event to `onPick` so it can open a new tab, and the svg is not given
  `tabindex -1` (only buttons need it, for `focusStage`); `label` names the group when no element does. `go()` keeps
  focus on a focused block across redraws.
- `kind` sets colour; the palette lives in `src/styles/iso.css` and default legend words in
  `src/lib/iso/labels.ts`. A new kind needs the `BlockKind` union, four `--kind-<kind>-top|left|right|on`
  variables (each a `light-dark()` pair; the five `course-*` kinds of the progress map copy the `--brand-<id>-top|left|right`
  colours, and a palette test keeps them equal) and one `:is(.iso-block, .swatch)[data-kind=…]` rule in `iso.css`, and a word in `KIND_LABEL`.
  A lesson can override the legend with `scene.legend`; `legendFor` also counts kinds from what-if replacement steps.
- `Scene.whatIf` (`label`, `options`: two values, the lesson's own first, `steps` keyed by 1-based number) holds whole
  replacement steps for the other value. They keep the block ids of the step they replace and have no `ask`.
  `sceneViewBox` measures both values, so the stage never resizes on a flip.
- A scene can have several floors (`scene.floors`, e.g. a heap page and its TOAST table). Keep floors apart
  in y by at least 2 so blocks on the front floor do not cover the back one, and by 3 where a front floor's
  blocks stand in the columns of a numbered floor behind it.
- A floor label runs along the floor's front strip. It shrinks to fit the floor (10 px, never below 9 px);
  `npm test` fails if it would need less, so keep labels short (about 4 characters per column) or name rows
  with `rowLabels` instead of explaining them in the label.
- Floors number their tiles on the slab's faces (`faceNumberMarks` in `stage.ts`): columns on the front face,
  and on multi-row floors rows on the right face, like a chessboard. `colLabels` / `rowLabels` replace the default
  1, 2, 3 (`row-layout` labels byte offsets: rows 0, 8 … 48, columns +0 … +7). `npm test`
  (`tile-numbers.test.ts`) fails if any block, or any floor drawn later, covers a face number in any step.
- The table under the stage is per lesson: `scene.inspector.columns` plus `rows` on each step
  (`cells` in column order and a `state` for the pill).
- A step's `code` is in the course's `codeLang` (`sql` for PostgreSQL, `shell` for messaging) unless the step sets
  `lang`. The panel's label reads psql or shell and the copy button "Copy SQL" or "Copy command".
- Shared lesson helpers (`slot`, `tup`, `pillar`, `row`) live in `src/courses/helpers.ts`.

## Writing lessons

Each course's plan is `docs/curricula/<course>.md` (PostgreSQL: 9 modules, 47 lessons; messaging: 8 modules,
32 lessons; Redis: 8 modules, 34 lessons; Kubernetes: 8 modules, 32 lessons; Observability: 8 modules, 29 lessons). Update its Status column when a lesson goes live; in a planned course also remove the title from
`Module.planned`. Messaging lessons draw with the names in `src/courses/messaging/kinds.ts` (`M.message`,
`M.producer`…), Redis lessons with `src/courses/redis/kinds.ts` (`R.key`, `R.value`, `R.client`…), Kubernetes lessons with
`src/courses/kubernetes/kinds.ts` (`K.pod`, `K.object`, `K.control`…), Observability lessons with
`src/courses/observability/kinds.ts` (`O.value`, `O.series`, `O.app`…), each with a
`legend(...)`, never raw kind strings; keep legends short enough to fit two lines at 375px. Use the project skill `/new-lesson` (`.claude/skills/new-lesson/SKILL.md`), which holds a
template.

**Advanced topics, plain language.** The reader writes SQL every day but has never looked inside PostgreSQL.

- Titles: a plain question or statement first ("Why UPDATE writes a new row"), the technical term second
  (in the summary or the first step).
- Define every term the first time it appears, in the same sentence. At most one new term per step.
- Short sentences, everyday words, active voice. Say "PostgreSQL writes", not "a write is performed".
- Analogies only when they are accurate ("the WAL is a diary written before the work").
- Concrete numbers over adjectives: "8 KB", "about 2 KB", "200 million", not "large" or "many".
- Content must be technically exact. Check every claim against the official docs or source (PostgreSQL; Kafka
  and RabbitMQ for messaging). For PostgreSQL note that
  /docs/current/ is the newest major version; check version-specific pages for the range you claim
  (`src/backend/access/heap/README.HOT` etc.) and list the sources in `further`. When a number depends on
  the version or on settings, say so or leave it out.
- State the versions it was checked against, with the product name (`versions`: "PostgreSQL 14 to 19").
- 6 to 10 steps. Each step: a title that names the thing, 1–2 short paragraphs (`<p>`, `<code>`, `<em>` only,
  60–110 words), one SQL statement or shell command a reader can paste and run, and the inspector rows for that
  state.
- No hype words ("powerful", "seamless", "unlock", "dive into", "under the hood"), no exclamation marks.

`npm test` checks every lesson: 6 to 10 steps, unique block ids per step, links that join blocks on stage,
inspector cells that match the columns, flat labels that fit, and per course a registry that matches the `live`
rows of `docs/curricula/<course>.md`, planned titles that the plan lists, and a planned course with no lessons.

**Questions.** Every lesson of every course asks 2 (PostgreSQL 95 with 20 picks, messaging 64 / 22, Redis 68 / 18,
Kubernetes 64 / 23, Observability 58 / 17). Where no pick on a stage is fair (repeated block names), a lesson asks two
chooses.
`questionProblems` in `src/lib/iso/question.ts` fails `npm test` on: a question on step 1; empty prompt or
explanation; markup other than `<code>`, exclamation marks, hype words; an explanation over 40 words or without a
final full stop; choose with fewer than 2 or more than 4 options, repeated or empty options, an option ending in a
full stop, or an answer outside the options; pick with options, an answer that is not a block of the previous step,
two blocks there with the same name, or a block labelled with the legend word of the answer's state. Beyond the
checker:

- About 2 per lesson, one choose and one pick where the stage allows. Never on step 1, never two on one step; the
  answer must be shown by step n, and the previous step's text must not already give it away.
- Pick only when the answer is not obvious from colour or focus and block names are unique.
- Aim for 3 options, the right one not noticeably longer. One explanation sentence, at most 40 words, ending with ".".
- Check every answer against the docs for the lesson's version range; wrong options must be wrong across it.
- Keep `update-writes-new-row` step 2 free of a question (`a11y.spec` presses → from step 1).

**What-if switches.** 22 lessons let the reader flip one setting and watch the steps that depend on it redraw.
PostgreSQL: `vacuum-cleans-up` (index on balance: no / yes; steps 2, 4, 5, 6), `uuid-page-splits` (fillfactor 90 / 100; all 7
steps), `work-mem` (work_mem 4MB / 2000MB; steps 1, 3, 4, 5, 6), `isolation-levels` (isolation: RR, then RC / RC, then
RR; steps 4, 5, which swap the levels), `ctes` (CTE: no keyword / MATERIALIZED; steps 1, 2, 3) and `lock-queue`
(lock_timeout: off / 2s; steps 3 to 7). Messaging: `kafka-transactions` (reader isolation.level: read_committed /
read_uncommitted; steps 8 to 10), `dead-letters` (x-queue-type: quorum / classic; steps 4, 6, 7, 8), `replication-isr`
(acks: all / 1; steps 2, 6 to 9), `acks-prefetch` (prefetch: 3 / 0; steps 2 to 8). Redis: `small-hashes`
(hash-max-listpack-value: 64 / 128; steps 4 to 7), `aof-rewrite` (aof-use-rdb-preamble: yes / no; steps 1 to 8),
`replication` (repl-backlog-size: 1mb / 2mb; steps 7, 9), `replica-lag` (WAIT 1 on order 6: no / yes; steps 6 to 9).
Kubernetes: `rolling-updates` (maxUnavailable: 25% / 0; steps 1, 3, 4, 6, 7, 8), `oom-eviction` (web QoS class:
Burstable / Guaranteed; steps 1 to 9), `persistent-volumes` (reclaim policy: Retain / Delete; steps 8, 9), `drain-pdb`
(PodDisruptionBudget: minAvailable 2 / none; steps 3 to 9). Observability: `alerting-rules` (for: 1m / 0s; steps 2, 5
to 9), `alertmanager` (group_by: [alertname, cluster] / ['...']; steps 1 to 8), `burn-rate-alerts` (SLO: 99.9% / 99%;
steps 1 to 9), `slos` (SLO: 99.9% / 99.99%; steps 2 to 8). `whatIfProblems` in `src/lib/iso/whatif.ts` fails `npm test` on: no label; not
two different values; fewer than two replaced steps, a step the lesson lacks or one equal to what it replaces; an
`ask`; text outside 60 to 110 words; exclamation marks or hype words. Every step check also runs on replacement steps,
and `lessons.test.ts` requires their blocks to stay inside the lesson's own frame. Beyond the checker:

- Replace every step the other value makes untrue, not only the obvious one.
- A replacement step must stand alone for a reader who flips at step 1: define any term whose defining step it
  replaces.
- Check claims for the whole version range, on both values.

## Writing interview situations

One data file per situation in `src/practice/<course>/`, listed in that folder's `index.ts`. The plain-language and
fact-checking rules for lessons apply. `situationProblems` fails `npm test` on: markup other than `<p>`, `<code>`,
`<em>` (only `<code>` outside prompt and answer), exclamation marks, hype words, fewer than 3 or more than 6 points, an
answer outside 80 to 220 words, not 2 or 3 follow-ups, a lesson that is not published, or sources without https.
Beyond the checker:

- The evidence must be enough to work out the cause, and its numbers must agree with each other and with the answer.
- The title, summary, prompt and hint must not give the cause away.
- The answer is in the first person, as said to an interviewer: cause, evidence, fix now, fix for good, trade-off.
- The weak answer is one people really give; say why it falls short, not that it is wrong.
- Where a course covers several products (Kafka and RabbitMQ), say which one a claim is about.
- A course's first set adds the "Practice N interview situations" link to its page and moves that page's baseline.
- Adding or renaming a PostgreSQL situation moves the `practice` baseline; `situation` holds `alter-table-outage`.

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

- Themes follow the OS (light or dark); the header toggle saves a choice (`src/lib/theme.ts`). Dark is the
  default design reference. The toggle's icons and its tooltip follow the theme in CSS; the tooltip says what a click
  does ("Switch to light theme" in dark) and is `aria-hidden`, since the name "Dark theme" and `aria-pressed` say the
  same to screen readers. Without JS the toggle is hidden.
  Every colour token is `light-dark(<light>, <dark>)` in `tokens.css` or `iso.css`. Never add a colour that
  exists in one theme only. Use the tokens; no raw hex in components except stage colours in `iso.css`.
- `npm test` checks the palettes: text 4.5:1 on every surface, control borders 3:1, flat-label ink 4.5:1 on
  its block, every block distinct from the floor, and any two kinds that share a lesson ΔE ≥ 15. A new kind
  needs both themes.
- Spacing uses `--space-1 … --space-11` (4/8 scale); no raw px for padding, margin or gap (borders,
  2px hairlines, tooltip or legend offsets, and `calc()` with `--header-h` are exempt: `base.css`
  scroll-padding, the `LessonPlayer` sticky top, the lessons page scroll-margin).
- Sharp radius (3–6px). Mono for labels, kickers, numbers and code.
- Motion means something: it shows a state change in the database. No decorative motion elsewhere.
- Autoplay only while on screen, never under `prefers-reduced-motion`, always with a pause control.
- Dialogs use native `<dialog>` with `showModal()`: Esc closes, focus returns to the opener; the player ignores
  arrow keys while one is open. Dialogs slide or fade only when the reader has not asked for reduced motion.
- Row and module progress marks go through `mountProgressMarks` (`data-progress-item`, `data-progress-label`,
  `data-module-done`, all holding `progressKey(course, slug)`); pages may summarise progress (counts, bars, the
  continue card) from `watchProgress`. localStorage keys: `system-guru:theme`, `system-guru:progress:v2`, `system-guru:quiz:v1`,
  `system-guru:practice:v1`.
- Controls are at least 44px in both directions (the Copy SQL button has a 44px hit area).
- Without JavaScript the site still reads: controls that need it are hidden (`<noscript><style>` in Base.astro and
  LessonPlayer), and a lesson prints every step (text, SQL, state table) in a `<noscript>` block with ids
  `step-N`, which the step list links to. `tests/e2e/nojs.spec.ts` covers it.
- Verify UI changes in the browser at 1440 and 375 wide before calling them done.

## Visual regression tests

- `npm run test:e2e` compares full-page screenshots and exact computed-style JSON against
  `tests/e2e/__screenshots__/<project>/`. The projects are `desktop` (1440) and `mobile` (375) in dark, and
  `desktop-light` and `mobile-light` in light. The stage spec runs on the two desktop projects only.
- Boxes in the style JSON are measured relative to the walked root (stage snapshots relative to the stage), so
  stage snapshots do not move when the page layout around them changes.
- `header.spec.ts` checks the header at 16 widths on `/observability/` (the longest wordmark) with the longest course
  name in the button, covering the sizes between the visual projects.
- A diff means the change is visible. An intended change is redesign work or a content edit: lesson text,
  a new lesson, a new module. The `course` baseline (`/postgres/`) holds every PostgreSQL lesson title and
  summary, `messaging` (`/messaging/`) every messaging lesson title and summary, `redis` (`/redis/`) every Redis lesson title
  and summary, `kubernetes` (`/kubernetes/`) every Kubernetes lesson title and summary, `observability` (`/observability/`)
  every Observability lesson title and summary, `home` the course list and lesson counts, `courses` (`/courses/`) the progress map card and the course panels, `map` the map card alone with progress seeded, `practice` the PostgreSQL situations list, `situation` one situation, `lesson` and
  the first stage hold `update-writes-new-row`, and the stage snapshots also read `gist-exclusion`,
  `checkpoints`, `table-pages` and `vacuum-cleans-up`.
- `whatif` is a player screenshot of `vacuum-cleans-up` step 4 with the other value ("yes") on.
- `question-choose` and `question-pick` are player screenshots of an open question (controls masked). Questions
  appear only after Next, so a baseline that moves with no saved answers is a bug, not a re-record.
- For an intended change, review the diff first, then re-record only the affected snapshots by test title,
  e.g. `npx playwright test -g "same: (home|course)$" --update-snapshots` or
  `npx playwright test -g "same: checkpoints" --update-snapshots`. Name what changed in the commit.
- Never re-record to make an unintended diff go away.
- Without `--project`, re-recording covers all four projects; add `--project=desktop` to limit it.
- Baselines are macOS + Playwright Chromium. Another OS renders different pixels and needs its own.
