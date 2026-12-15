# Postgres Guru redesign — design

Agreed 2026-12-15. Scope: a new visual identity, new navigation and page flows, and a code restructure, done in
three phases on one branch. Each phase leaves the site building, `npm run check` clean, and is verified in the
browser at 1440 and 375 wide before the next starts.

Decisions taken with the user:

- Scope: everything (identity, UX, code), phased.
- Theme: follows the OS (light or dark); the header toggle saves a choice. Dark is the default design reference.
- Lesson page: keep stage-left / text-right; the course outline moves into a slide-over drawer.

## Problems this fixes

- Home shows no modules and no progress; it is a hero and three points.
- The lessons page is one long list of 47 lessons: no search, no status filter, no module jump.
- On mobile the stage sits below the crumbs, meta and legend; step controls scroll away.
  There is no previous-lesson link and no course outline on a lesson page.
- Colours are raw hex values, so a second theme is not possible. Styles live in one large file plus
  page-scoped blocks. Fonts load from Google. No tests, no formatter. The CLAUDE.md lesson rules
  (6–10 steps, short labels, stable ids) are checked by hand.

## Out of scope

Lesson content, the stage renderer's animation logic, accounts or synced progress, new site sections.

---

## Phase 1 — Foundation (no visible change)

### Folder layout

```
src/
  components/
    layout/    SiteHeader, SiteFooter
    ui/        Icon, PlayButton                       (+ Drawer, Dialog in Phase 3)
    home/      HeroStage, hero-scene.ts
    course/    LessonRow                              (+ module progress, drawer outline in Phase 3)
    lesson/    LessonPlayer, Inspector, SqlBlock, StepList, LessonHeader, LessonEnd
  layouts/     Base.astro (html shell only)
  lib/
    iso/       types, stage, player, labels (unchanged API)
    progress.ts, continue.ts (the "continue lesson N" logic, moved out of Base.astro)
    sql.ts
  lessons/     unchanged: data files, helpers, modules, registry
  styles/
    tokens.css   semantic variables per theme
    base.css     reset, element styles, utilities (.wrap, .sr-only, .kicker, .lede, .link)
    iso.css      stage shades, now as variables
  pages/       index, lessons/index, lessons/[slug], 404
tests/
  unit/        vitest
  e2e/         playwright
```

Lessons stay TypeScript data. Content collections would add a schema layer for typed scenes that are
already typed; no gain.

### Tokens

Every colour becomes a semantic variable: `--bg`, `--bg-raise`, `--surface`, `--surface-2`, `--line`,
`--line-strong`, `--text`, `--text-2`, `--text-muted`, `--accent`, `--accent-ink`, `--accent-hover`, and the
signal colours `--warn`, `--danger`, `--info`, `--chunk`, `--key`, `--frozen`, plus `--code-bg`, `--grid-dot`,
`--tok-str`, `--tok-com`. Components use only these. Stage shades in `iso.css` become
`--kind-<kind>-top|left|right|on` and `--stage-*` variables, shared by blocks and legend swatches. Phase 1 gives them today's values, so nothing changes
on screen.

### Fonts

Use Astro's built-in fonts API (`fontProviders`, Astro 7.5) to self-host IBM Plex Sans and JetBrains Mono,
weights 400/500/600 (as today), with preload for the text face. Removes the Google Fonts request.

### Tooling

- Prettier + `prettier-plugin-astro`; `npm run format`, `npm run format:check`.
- Vitest (`npm test`):
  - `sql.ts` highlighting cases.
  - `progress.ts` read/write/validate with a fake `localStorage`.
  - `continue.ts`: which lesson the "Continue lesson N" button opens.
  - A lesson-data checker over every registered lesson: 6–10 steps; unique `Block.id` within a step;
    links join blocks on stage; flat labels (h < 1) fit their top face at ≥ 10px (the stage now shrinks a
    flat label to fit, fixing "14-20" in `gist-exclusion`, which is clipped today); every inspector row has one cell per column; every lesson's `module` exists in `modules.ts`;
    registry order and slugs match the `live` rows of `docs/curriculum.md`.
- Playwright (`npm run test:e2e`) against `astro preview`: a screenshot baseline of home, lessons page and one
  lesson taken before any change (Phase 1 must keep it); keyboard stepping; an axe accessibility scan; all at
  1440×900 and 375×812.
- `npm run verify` runs check, format:check, unit tests and the Playwright suite (which builds the site).

### Site basics

`@astrojs/sitemap`, canonical link per page, a 404 page in the site style. `site` in `astro.config` stays
a placeholder until there is a real domain.

---

## Phase 2 — Visual system

### Themes

- `html[data-theme="dark"|"light"]`. With no saved choice, follow `prefers-color-scheme`.
- A tiny inline script in `<head>` sets `data-theme` before first paint (no flash). The choice is saved
  in `localStorage` under `postgres-guru:theme`.
- Toggle in the header: an icon button with `aria-pressed` (pressed = dark), cycling dark ↔ light (with no
  saved choice the OS setting applies). Its moon/sun icons follow the theme in CSS, so they are right before
  any script runs. A tooltip mirrors the accessible name for sighted users only: `aria-hidden`, no tooltip
  role, shown on hover (where hover exists) and keyboard focus, hidden by Escape. Without JS the toggle is
  hidden.
- `meta name="theme-color"` per scheme.

### Palette

- Dark: a deeper neutral ink base, slightly warmer than today's navy; teal stays the accent.
- Light: off-white paper (not pure white), dark ink text, a darker teal accent that passes 4.5:1 on paper.
- No violet or lavender. Contrast ≥ 4.5:1 for text, ≥ 3:1 for UI borders that carry meaning.
- Exact values are chosen during Phase 2 with the `ui-ux-pro-max` palettes as a starting point and checked
  with a contrast script; they are recorded in `tokens.css` comments.

### Stage in light mode

Each block kind gets light-theme top/left/right shades. The floor becomes a light grid on paper. Check that
every pair of kinds in each lesson legend is distinguishable (ΔE and a greyscale screenshot check).
Links (`ctid` amber, `points`/`sees` sky) get darker variants for paper.

### Type and spacing

- Fluid type scale `--step--1 … --step-4` kept, re-tuned for both themes; body 16–17px, line-height 1.6.
- Spacing scale on a 4/8 rhythm: `--space-1 … --space-11`; components stop using ad-hoc pixel values.
- Radius stays 3–6px. Mono for kickers, labels, numbers and code.
- One button pair (primary, ghost) plus icon buttons. Every control answers hover and press; visible focus ring.

Done 2026-12-15: palettes as approved; the spacing scale has 11 steps (4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96 px); the greyscale screenshot check was replaced by the ΔE test in tests/unit/palette.test.ts; the type scale is unchanged (16px body is inside the 16–17px range, and both themes read well at it); `frozen` is `#93c5fd` in both themes so it differs from `txn`; dark `neutral` is `#4a443d` so its legend swatch shows on the card.

---

## Phase 3 — Pages and UX

### Header (all pages)

Brand · Lessons · Search (⌘K / Ctrl K) · theme toggle · "Continue lesson N" primary button.
The header steps down to stay on one line: at ≤ 900px "How it works" goes and search becomes an icon; at ≤ 640px
the Lessons link and the wordmark go too. The Lessons link stays in the footer and in search.

### Search dialog

- A build-time JSON index of lessons: number, title, summary, step titles, module number and title.
  (Lessons have no separate `term` field; step titles carry the technical terms.)
- Native `<dialog>`, focus trapped, Esc closes and restores focus. Results filter as you type
  (case-insensitive substring over every indexed field; title matches rank first), arrow keys move, Enter opens.
- An empty query lists the 9 modules. No matches: a line saying so, with a link to the lessons page.
- No library; 47 entries.

### Home

1. Hero: headline, lede, primary button (Start / Continue), the looping hero stage with a pause button.
2. Continue card, shown only when there is saved progress: lesson title, step reached, a resume button.
3. Modules: 9 entries in a grid (3 / 2 / 1 columns), each with number, title, blurb, lesson count, and a
   progress bar from saved progress. Each links to its section on the lessons page.
4. How a lesson works: stage, inspector, statement (today's three points).

### Lessons page

- Header: title, lede with counts and hours.
- Sticky jump bar of the 9 module numbers (horizontal scroll inside the bar on narrow screens, never the page),
  current module highlighted while scrolling.
- Status filter chips: All · In progress · Done · Not started, with counts. A filtered module with zero lessons
  hides; all zero shows a line and a "Show all" button.
- Lesson rows as today plus status (check, "Step 3 of 8", minutes). Reset progress stays, with a named
  confirmation.

### Lesson page

- Top: breadcrumbs (Lessons / Module 01 / Lesson 2) with a "Course" button that opens the drawer; title;
  one line of meta (minutes · versions · completed badge). "You should know" moves into a disclosure under
  the title; a prerequisite whose text equals a lesson title links to that lesson, others stay plain text.
- Player, desktop (≥ 1024px): stage card sticky on the left with the inspector under it; text column on the
  right: step index, title, body, SQL with a copy button, controls, step list.
- Player, mobile: title → stage → step text → SQL → inspector → step list (folded in a disclosure).
  Prev / play / next controls pinned to the bottom of the viewport inside the player's section
  (`position: sticky; bottom: 0`), with safe-area padding.
- Course drawer: slides from the left, lists all modules and lessons with progress, current lesson marked
  and scrolled into view. Focus trapped, Esc and backdrop close it, focus returns to the Course button.
  Under reduced motion it appears without sliding.
- Below the player: "What to keep", "Read the source", then a previous / next lesson pair.
- Hash `#step-N` and arrow keys keep working.

### 404

Title, one line, a link to the lessons page and the search button.

### Documentation

Update CLAUDE.md (dark + light, folder layout, new commands, token names, test rules) and the
`/new-lesson` skill template to the new component paths.

Done 2026-12-15: the search index is a static `/search.json`, fetched the first time the dialog opens or a search button is hovered or focused; it is about 31 KB (11 KB gzipped), so it is not inlined into every page; search is an ARIA combobox (the input is `role="combobox"`, results are a `role="listbox"` with `aria-activedescendant`); the course drawer is a native `<dialog>` styled as a left panel, and a backdrop click closes it; the lesson page keeps the one-sentence summary under the title; the step list sits in a `<details>`, open in the HTML so it shows without JavaScript; an inline script folds it below 1024px before the first paint, `player.ts` keeps it in sync, and at 1024px and up its summary is hidden; the status filter is not stored in the URL or in storage and resets on each visit. Added while building: the header steps down at 900px and 640px (see Header above); jump-bar links to modules hidden by the filter are dimmed and `aria-disabled`; the Copy SQL button has a 44px hit area; focus scrolls clear of the pinned mobile controls; the step-list fold is synced by `player.ts` (open at ≥ 1024px).

---

## Error and edge handling

- No JavaScript: stage shows the noscript note; step text, SQL, step list (as links to `#step-N`), lists and
  links still work; search button hidden; theme follows the OS.
- `localStorage` blocked or corrupt: progress and theme fall back to defaults silently (existing `isEntry`
  validation kept).
- Lessons removed or renumbered: saved progress for unknown slugs is ignored.
- Reduced motion: stage steps without tweens, hero does not autoplay, drawer and dialog do not slide.

## Testing and acceptance

- `npm run verify` green at the end of every phase.
- Playwright + axe: no serious or critical violations on home, lessons, one lesson, 404, in both themes,
  at 1440 and 375.
- Manual browser pass per phase: no horizontal page scroll at 375; targets ≥ 44px; focus visible; theme has
  no flash on reload; drawer and dialog keyboard flow.
- Phase 1 acceptance includes screenshots before and after showing no visible change.
