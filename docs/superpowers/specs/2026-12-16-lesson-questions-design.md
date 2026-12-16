# Lesson questions — design

Agreed 2026-12-16. Part A of four that make lessons more active (A questions, B progress map, C what-if switches,
D playground); B to D get their own designs later. Part A adds two kinds of question to the lesson player:
**choose** (predict what the next step does, from 2–4 answers) and **pick** (click a block on the stage). Both
share one engine, one data field and one score.

Decisions taken with the user:

- Content scope: the PostgreSQL course first, about 2 questions in each of its 47 lessons. Other courses follow
  later, one course at a time, each as its own content change. The engine works for every course from day one.
- Flow: the player asks before the step plays, with a "Show me" button that skips the question. Nobody is
  blocked.
- Score: saved per lesson in this browser, shown in the finish panel and on the course page.

## Out of scope

Questions in the messaging, Redis, Kubernetes and Observability courses (later content changes), a list of missed
questions, questions on the home page's looping stage or the "How a lesson is built" section, any server or
account.

---

## Data

`src/lib/iso/types.ts` gains:

```ts
/** A question asked before a step plays, while the previous step is on stage. */
export interface Question {
  /** choose: answer buttons. pick: the reader clicks a block on the stage. */
  kind: 'choose' | 'pick';
  /** The question. Trusted HTML: plain words and <code> only. */
  prompt: string;
  /** choose only: 2 to 4 answers, plain words and <code>. */
  options?: string[];
  /** choose: index into options. pick: id of a block on the previous step's stage. */
  answer: number | string;
  /** One sentence shown after the reader answers, right or wrong. Plain words and <code>. */
  explain: string;
}
```

and `Step.ask?: Question`. A question belongs to the step it leads into: `steps[n].ask` is asked while
`steps[n - 1]` is on stage. A pick's answer is therefore a block that is already drawn; blocks that only appear
in step n cannot be picked.

## Player flow

`src/lib/iso/player.ts` gains an **asking** state.

- **Entering.** When Next, the → key or autoplay would show step n and `steps[n].ask` exists, the player does not
  call `show(n)`. It stops autoplay, hides the step text (`[data-narrative]`), and shows the question panel
  (cloned from a `<template>` in `LessonPlayer.astro`) in its place: a kicker "Question · before step n+1", the
  prompt as the heading, then for choose one button per option, then a "Show me" button. Focus moves to the
  prompt heading (`tabindex="-1"`).
- **Pick.** The stage turns every block of the current step into a button: the block's `<g>` gets `role="button"`,
  `tabindex="0"` and an `aria-label` from `blockName()`: "Block <label>" (else the block id) plus where it stands, in the words the
  floor prints (`placeOf()`: "on tile 3", "on column +8" with column labels, "on column 2, row 3" on multi-row floors,
  and " of <floor label>" when the scene has several floors). It never names the block's colour, kind or state. Blocks answer hover
  and focus with an outline drawn in `--accent`, and Enter or Space picks. `IsoStage` gets
  `setPickable(on, { onPick, name, labelledBy })` so the player does not reach into the SVG; while picking, the
  svg is a `group` named by the prompt (`aria-labelledby`) instead of one `img`, and its labels and arrows are
  `aria-hidden` (each block's name already carries its label). The stage comes before the panel in the document,
  so Tab from the prompt would never reach the blocks: with a mouse or keyboard, focus starts on the stage group
  itself (`tabindex="-1"` while picking, outlined in `--accent`; the first block may be the answer, so none is
  chosen for the reader, and Tab moves into the blocks) and the hint reads "Click a block on the stage, or use Tab and Enter."; on touch screens (`pointer: coarse`) it
  starts on the prompt and the hint reads "Tap a block on the stage."
- **Answering.** A choice or a pick records the answer, removes the buttons, and calls `show(n)`. Above the step
  text a feedback line (`.feedback`, `tabindex="-1"`, focused so it is read out) reads "Right." or "Not quite: <the right
  answer>." followed by `explain`. For a pick, the right answer is named by its block label. The line stays until
  the reader leaves step n.
- **Show me** calls `show(n)` with no feedback line and records nothing. Next, → or the play timer while a
  question is open do the same. Play while a question is open does it too, then plays on from step n.
- **Focus.** When a question closes while focus is in its panel or on a pickable block (Show me, → or ← with the
  prompt focused), focus moves to Next, so it never falls back to the page; at the last step, where Next is
  disabled, to Prev. An answer then moves it on to the feedback line.
- **Leaving without answering.** Prev, the step bar, the step list, `#step-n` links and Esc (pressed anywhere in the
  player: the panel, a focused block or the stage) close the question and go where they point. Only moving forward from n−1 to n asks. Re-entering step n
  that way asks again; the newest answer replaces the old one.
- **Without a slug** (the home page's player, the "How a lesson is built" still), questions are never asked.
  Only lessons ship with `ask`, so this is a guard, not a feature.

Reduced motion changes nothing here: the panel appears without a slide, as the step text already does.

## Layout

The question panel occupies the step text's slot in `.player__text`, so on desktop it sits right of the stage and
below 1024px it sits under the stage, where the stage stays visible for picking. Answer buttons are full-width
rows at least 44px tall, mono option letters (A, B, C, D) on the left, using the existing button tokens; every
button answers hover, press and focus. "Show me" is a quiet text button on the panel's right. Spacing uses the
`--space-*` scale; colours are existing tokens. The feedback line uses `--text` with a small mark from `Icon`
(`check` in `--accent` when right, `x` in `--warn` when wrong); the words carry the meaning, not the colour. No
new colour tokens.

## Score

New module `src/lib/quiz.ts`, store key `system-guru:quiz:v1`:

```ts
/** "<course>/<slug>" → step index (as a string) → right or wrong. */
export type QuizStore = Record<string, Record<string, boolean>>;
export function saveAnswer(key: string, step: number, right: boolean): void;
export function scoreOf(store: QuizStore, key: string, steps: number[]): Score; // { right, answered, questions }
export function clearAnswers(prefix: string): void; // one lesson ("postgres/toast") or a course ("postgres/")
export function watchQuiz(fn: (store: QuizStore) => void): void;
```

Same rules as `progress.ts`: invalid data is ignored, storage failures are silent, every write dispatches an event
and the `storage` event covers other tabs. The progress store is not touched.

- **Finish panel** (`LessonEnd.astro`): when the lesson has questions and at least one is answered, a line
  "3 of 4 right" with a "Try again" button. Try again clears this lesson's answers and opens step 1
  (`#step-1`). Unanswered questions count as not right; the line says "3 of 4 right · 1 skipped" when some were
  skipped.
- **Course page** (`LessonRow` marks rows with `data-quiz-item` / `data-questions`; the script in
  `pages/[course]/index.astro` writes the score): lessons with questions show "3/4 right" in mono beside the status
  mark once any answer is saved, and every row then shares the same columns; the cell's accessible text is "3 of 4 questions right". "Reset progress" also calls
  `clearAnswers(prefix)`.
- The lesson's question steps are known at build time and written into the page as `data-questions` (a JSON
  array of step indexes, from `questionSteps`), so answers to questions since removed are not counted.

## Without JavaScript

In the `<noscript>` step list each step with `ask` prints, before its text, the question, the options as a list
for choose, and a closed `<details>` "Answer" holding the right answer and `explain`. For pick, the printed form
names the blocks to choose from as a list of their names (`blockName`), since there is no stage.

## Content

About 2 questions per PostgreSQL lesson, about 94 in all: where the stage allows, one choose and one pick.

- Ask about something the next step shows: a stamp, which version a snapshot sees, which block goes, which lock
  waits. Never trivia that no step explains.
- House writing rules apply: plain words, short sentences, no hype words, no exclamation marks.
- Every answer and explanation is checked against the PostgreSQL docs or source for the versions the lesson
  already states. Wrong options must be wrong for every version in that range.
- No question on step 1 of a lesson.

## Tests

- **Lesson-data checker** (`tests/unit/lessons.test.ts`), for every course: no `ask` on step 1; choose has 2–4
  options and an answer index inside them; pick has no options and its answer is a block id present in the
  previous step; options are unique and end without a full stop; prompt, options and explain use only `<code>`
  as markup, no exclamation marks and no hype words; explain is at most 40 words; a pick's previous stage has no block labelled with the legend word of the
  answer block's kind (in step n, else n−1), so a label cannot name the answer's state, while actors labelled
  "producer" or "client" are fine. The rules live in
  `questionProblems()` in `src/lib/iso/question.ts`, which `tests/unit/question.test.ts` tests directly.
- **Unit** (`tests/unit/quiz.test.ts`): save and read, latest answer wins, score counts, clearing one lesson and
  one course, bad stored data ignored.
- **End-to-end** (new `tests/e2e/questions.spec.ts`): Next on a step with a choose question shows the panel and
  not the step; a right answer plays the step with "Right."; a wrong answer names the right one; Show me plays
  the step with no feedback; a pick answered by keyboard (Tab to a block, Enter); Prev and the step bar skip the
  question; autoplay stops at a question; the finish panel's score and Try again; the course page's "3/4 right" and
  Reset progress clearing it; axe on an open question and on pick mode. `nojs.spec.ts` checks the printed
  question and its closed answer.
- **Visual baselines.** Questions appear only after Next, so no baseline should move. If the course page or
  finish panel changes with no saved answers, that is a bug, not a re-record. A new screenshot of an open
  question (choose and pick) is added to the lesson visual tests on all four projects.

## Build order

1. Types, checker rules, quiz store and its unit tests.
2. Player asking state, stage pick mode, question panel, feedback line; e2e on one lesson with hand-written
   test questions.
3. Score in the finish panel and on the course page; Reset progress; no-JS printing.
4. Content: questions for the 47 PostgreSQL lessons, module by module, each checked against the docs.
5. `npm run verify`, browser check at 1440 and 375 in both themes, CLAUDE.md updated (data model, player
   flow, quiz store key, writing rules for questions).
