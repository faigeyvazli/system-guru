# What-if switches — design

Agreed 2026-12-17. Part C of four that make the site more active (A lesson questions, shipped; B progress map,
shipped; C what-if switches; D playground). A lesson can carry a switch between two values of one setting. Flipping it
keeps the reader on the same step and morphs the stage, text, code and table into the other value's version of that
step.

Decisions taken with the user:

- Content: six PostgreSQL lessons first (below). Other courses later, as their own content changes. The engine works
  for every course from day one.
- Flip: the player stays on the step it is on. Both versions have the same steps; a replaced step morphs on stage.
- Questions: paused on the other value. Steps play without asking and the score does not change.
- Data: the scene lists only the steps that change; each listed step replaces that step number whole.

## Out of scope

Saving the switch, putting it in the URL, more than two values, more than one switch per lesson, questions about the
other value, indexing the other value's text in search, side-by-side comparison, switches outside the lesson player
(home page anatomy).

---

## Data

In `src/lib/iso/types.ts`:

```ts
export interface WhatIf {
  /** The setting's name, shown in mono: 'fillfactor', 'work_mem', 'lock_timeout'. */
  label: string;
  /** [the lesson's own value, the other value], shown on the two buttons: ['90', '100']. */
  options: [string, string];
  /** Step number (1-based) → the whole step under the other value. */
  steps: Record<number, Step>;
}
// Scene.whatIf?: WhatIf
```

- A replacement step is a complete `Step`: title, body, code, blocks, links, rows. It never has an `ask`.
- It keeps the block ids of the step it replaces wherever the block is the same physical thing, so the stage morphs
  (glide, drop, sink, hop) instead of rebuilding.
- Lesson files stay data only. A lesson builds its replacement steps with the same helpers (`slot`, `tup`, `pillar`,
  `row`) and may share constants between both versions.

Pure helpers in a new `src/lib/iso/whatif.ts` (no DOM, usable at build time and in the browser):

- `stepsFor(scene, which: 0 | 1): Step[]` — `scene.steps` for 0; for 1, the same list with each listed step replaced.
- `changedSteps(scene): number[]` — the replaced step numbers, ascending (1-based).
- `changedWords(scene): string` — "step 3", "steps 3 and 5", "steps 2, 3 and 5".
- `whatIfProblems(scene): string[]` — the switch rules below; empty when the lesson has no `whatIf`.

## Look

- **Switch:** a row directly above the stage card (the legend is drawn inside the card's top edge and already takes
  two lines at 375px, so the switch gets its own row), first in the stage column at every width. A mono label
  "What if" and the setting's name (`fillfactor`), then two buttons with the two values, the lesson's own first.
  The buttons sit in a `role="group"` named "What if: fillfactor" and use `aria-pressed`; the lesson's own value is
  pressed when the page opens. Each button is at least 44px in both directions, answers hover and press, and has the
  site's focus ring. Colours and spacing from the tokens.
- **Where it matters:** one line under the switch, "Changes steps 3 and 5" (`changedWords`), in the muted text
  colour. In the step bar, a replaced step's segment carries a small notch (drawn with CSS, `aria-hidden`, in the
  warn colour, amber), so the reader sees which steps to look at. Step bar names ("Step 4: <title>") and step list titles follow the version
  on stage.
- **Off the lesson's path:** while the other value is on, a kicker above the step title reads
  "What if fillfactor = 100" (mono, warn colour: amber, not the accent, which the pressed button uses). It is part of the narrative, so the step text's live region does
  not announce it twice: the switch's pressed state already says which value is on.
- **Server-rendered:** the switch, the line and the notches are in the HTML, so the page does not move when the script
  loads. Hidden without JavaScript, like the other player controls (`<noscript><style>` in `LessonPlayer.astro`).
- Lessons without `whatIf` render exactly as now: no switch markup, no notches, no new classes on existing elements.

## Behaviour

- **Flip:** the player swaps its step list (`stepsFor`) and redraws the current step with `IsoStage.go()`, the same
  in-place swap the progress map uses. The stage diffs by block id, so a replaced step morphs; under
  `prefers-reduced-motion` it swaps at once, as between steps today. The step title, body, code (and its copy
  button), inspector rows, step bar tips and step list titles change with it. Focus stays on the pressed button,
  whether or not the browser focuses a clicked button. The pressed button does nothing on click and does not answer
  hover or press (default cursor); the other one does. An answer's feedback line goes with the replaced step text.
- **Shared step:** a flip on a step that is not replaced changes nothing on stage; the text stays too, and so does
  an answer's feedback line. The
  "Changes steps …" line says where to look.
- **Frame:** `sceneViewBox(scene)` measures the replacement steps as well, so the stage frame is the same for both
  values and nothing jumps on a flip.
- **Questions:** while the other value is on, the player never asks (`ask` is skipped on Next, →, autoplay). Answers
  already saved stay, and the score is unchanged. Flipping while a question is open closes it unanswered (as leaving a
  step does now) and then flips; focus stays on the switch.
- **Progress:** steps reached count in either version; the step numbers are the same. Finishing the lesson on either
  value marks it done.
- **Links:** `#step-N` opens step N on the lesson's own value, also as a hash change on an open page (the finish
  panel's "Try again" sets `#step-1`, so its questions ask again). The switch is not saved; every visit starts on the
  lesson's own value.
- **Autoplay:** works on either value; flipping does not stop or start it. A flip on a replaced step restarts the
  step timer, since the reader has new text to read; a flip on a shared step leaves the timer running.
- **Keys:** the switch's buttons take Enter and Space as buttons do; the player's ← → keep stepping.
- **No JavaScript:** the printed steps are the lesson's own version, followed by one line: "With fillfactor 100,
  steps 3 and 5 differ. Turn on JavaScript to see them." (`changedWords`).

## The six lessons

| Lesson             | Label             | Values                       | Replaced steps |
| ------------------ | ----------------- | ---------------------------- | -------------- |
| `vacuum-cleans-up` | index on balance  | no / yes                     | 2, 4, 5, 6     |
| `uuid-page-splits` | fillfactor        | 90 / 100                     | 1 to 7         |
| `work-mem`         | work_mem          | 4MB / 2000MB                 | 1, 3, 4, 5, 6  |
| `isolation-levels` | isolation         | RR, then RC / RC, then RR    | 4, 5           |
| `ctes`             | CTE               | no keyword / MATERIALIZED    | 1, 2, 3        |
| `lock-queue`       | lock_timeout      | off / 2s                     | 3 to 7         |

`uuid-page-splits` and `isolation-levels` got different settings than planned, agreed with the user: fillfactor
instead of random vs time-ordered UUIDs (which the lesson already walks through), and a swap of the two steps' levels
(the lesson has no single level).

- `vacuum-cleans-up` was first planned as fillfactor 100 vs 90, but its stage is one page: a full page would send
  the new versions to a page the stage does not draw. An index on `balance` shows the same lesson (HOT or not) on
  the one page.
- The exact values, and which steps change, are settled while writing each lesson, against the docs for the
  lesson's version range. Every replaced step follows the lesson rules in CLAUDE.md (60–110 words, one new term,
  one runnable statement, plain words).
- Where a lesson already walks through both values in turn (`uuid-page-splits`, `isolation-levels`), the other
  version replaces only steps where it adds something the lesson does not show. If no such steps exist, the lesson
  gets a different setting, agreed with the user before it is written.

## Checks

`npm test` (in `lessons.test.ts` and the stage tests) runs every replacement step through the same checks as a
normal step: unique block ids, links that join blocks on stage, inspector cells that match the columns, flat labels
and floor labels that fit, arrows clear of labels, face numbers uncovered, 60–110 words, no hype words or
exclamation marks. The palette ΔE rule counts kinds that only appear in replacement steps.

`whatIfProblems` adds:

- `label` not empty; two options, both not empty, different from each other.
- At least two replaced steps; every step number an integer from 1 to the lesson's step count.
- A replacement differs from the step it replaces (title, body, code, blocks or rows).
- A replacement has no `ask`.
- Replacement blocks stay inside the frame the lesson's own steps need (`sceneViewBox` with and without `whatIf`
  is the same), so adding a switch never moves a lesson's stage.

End-to-end, a new `tests/e2e/whatif.spec.ts` on `vacuum-cleans-up`:

- The switch starts on the lesson's own value; the line names the replaced steps; the notched segments are the
  replaced ones.
- A flip on a replaced step keeps the step number, changes the stage blocks, the title and the code, and shows the
  kicker; flipping back restores them.
- On the other value, Next into a step with `ask` plays it without a question.
- A question open at the flip closes; focus is on the switch.
- axe passes with the switch flipped; keyboard reaches and presses both buttons.
- A lesson without `whatIf` has no switch.

`nojs.spec.ts` checks the switch is hidden and the note is printed.

## Baselines

- The `lesson` screenshot is `update-writes-new-row`, which gets no switch: unchanged.
- `vacuum-cleans-up` is one of the stage snapshots. They cover the svg on the lesson's own value, so they should not
  move, provided its replacement blocks stay inside the frame its own steps already need (`sceneViewBox` would
  otherwise grow). Keep them inside; if a snapshot moves anyway, that is a bug, not a re-record.
- New: a `whatif` player screenshot of `vacuum-cleans-up` on a replaced step with the other value on (controls masked,
  like `question-choose`), on all four projects.

## Order of work

1. Types, `whatif.ts` with unit tests, checker wiring, `sceneViewBox`.
2. Player and switch markup, styles, no-JS note, with `vacuum-cleans-up` as the first lesson; `whatif.spec.ts`; the
   `whatif` baseline.
3. One task per remaining lesson: `uuid-page-splits`, `work-mem`, `isolation-levels`, `ctes`, `lock-queue`. Each
   checked against the PostgreSQL docs for its version range and reviewed for accuracy.
4. CLAUDE.md (data model, player, checks, the six lessons); `docs/curricula/postgres.md` unchanged.
