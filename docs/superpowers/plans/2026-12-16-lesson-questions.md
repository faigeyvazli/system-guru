# Lesson questions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lessons ask "predict the next step" (choose) and "click the block" (pick) questions before chosen steps,
score the answers per lesson in this browser, and the 47 PostgreSQL lessons get about two questions each.

**Architecture:** A step can carry `ask: Question`. Pure helpers in `src/lib/iso/question.ts` name blocks, format
answers and validate questions (the lesson-data test calls the validator). `src/lib/quiz.ts` stores answers in
localStorage like `progress.ts` does. The player gains an "asking" state that clones a `<template>` from
`LessonPlayer.astro` in place of the step text; `IsoStage.setPickable()` turns blocks into buttons. Every element
the questions add is created by script only when needed, so pages with nothing answered render exactly as today
and no screenshot or style baseline moves.

**Tech Stack:** Astro 7, TypeScript strict, plain browser TS, Vitest (node), Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-12-16-lesson-questions-design.md`

**Rules that apply to every task** (from CLAUDE.md): colours only from tokens (`--accent`, `--warn`, `--text`,
`--text-muted`, `--surface`, `--line`, `--line-strong`), spacing only `--space-*`, controls ≥ 44px, every control
answers hover and press, Prettier formatting (`npm run format` before each commit), commits end with
`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Work on a branch `lesson-questions`, never on `main`
(a push to `main` deploys).

---

## File map

| File                                                     | Change                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------- |
| `src/lib/iso/types.ts`                                   | `Question`, `Step.ask`                                              |
| `src/lib/iso/question.ts`                                | new: `LETTERS`, `questionSteps`, `tileOf`, `blockName`, `isRight`, `answerHtml`, `feedbackHtml`, `questionProblems` |
| `src/lib/quiz.ts`                                        | new: answer store                                                   |
| `src/lib/iso/stage.ts`                                   | `setPickable()`, click and key handling                             |
| `src/styles/iso.css`                                     | pick-mode hover, focus and press styles                             |
| `src/lib/iso/player.ts`                                  | asking state, feedback line                                         |
| `src/components/lesson/LessonPlayer.astro`               | `<template data-question-tpl>`, styles, no-JS question             |
| `src/components/lesson/StaticQuestion.astro`             | new: the printed question for the no-JS step list                   |
| `src/components/lesson/LessonEnd.astro`                  | score line and Try again                                            |
| `src/components/course/LessonRow.astro`                  | `data-quiz-item`, score styles                                      |
| `src/pages/[course]/index.astro`                         | score per row, Reset clears answers                                 |
| `src/courses/postgres/*.ts`                              | `ask` on about 2 steps per lesson                                   |
| `tests/unit/question.test.ts`, `tests/unit/quiz.test.ts` | new                                                                 |
| `tests/unit/lessons.test.ts`                             | calls `questionProblems`                                            |
| `tests/e2e/questions.spec.ts`                            | new                                                                 |
| `tests/e2e/nojs.spec.ts`, `tests/e2e/visual.spec.ts`     | printed question; screenshots of an open question                   |
| `CLAUDE.md`, the spec                                    | document the feature                                                |

---

### Task 0: Branch

- [ ] **Step 1: Create the branch**

```bash
git switch -c lesson-questions
```

---

### Task 1: Question type and pure helpers

**Files:**

- Modify: `src/lib/iso/types.ts` (after `CodeLang`, and inside `Step`)
- Create: `src/lib/iso/question.ts`
- Test: `tests/unit/question.test.ts`

- [ ] **Step 1: Add the type**

In `src/lib/iso/types.ts`, after the `CodeLang` type, add:

```ts
/**
 * A question asked before a step plays, while the previous step is still on stage (`steps[n].ask` is asked with
 * `steps[n - 1]` drawn). Text fields are trusted HTML from the lesson file: plain words and <code> only.
 */
export interface Question {
  /** choose: answer buttons ("predict the next step"). pick: the reader clicks a block on the stage. */
  kind: 'choose' | 'pick';
  prompt: string;
  /** choose only: 2 to 4 answers, no full stop at the end. */
  options?: string[];
  /** choose: index into options. pick: id of a block on the previous step's stage. */
  answer: number | string;
  /** One sentence, at most 40 words, shown after the reader answers, right or wrong. */
  explain: string;
}
```

and inside `interface Step`, after `rows?: InspectorRow[];`:

```ts
  /** Asked before this step plays. Never on the first step. */
  ask?: Question;
```

- [ ] **Step 2: Write the failing tests**

Create `tests/unit/question.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  answerHtml,
  blockName,
  feedbackHtml,
  isRight,
  questionProblems,
  questionSteps,
  tileOf,
} from '@/lib/iso/question';
import type { Question, Scene } from '@/lib/iso/types';

const b = (id: string, x: number, label?: string) => ({ id, x, y: 0.14, kind: 'live' as const, label });
const choose: Question = {
  kind: 'choose',
  prompt: 'What does <code>UPDATE</code> do to the old version?',
  options: ['Changes it in place', 'Stamps its xmax'],
  answer: 1,
  explain: 'It stamps <code>xmax</code> and writes a new version.',
};
const pick: Question = { kind: 'pick', prompt: 'Which version dies?', answer: 't1', explain: 'The one A replaced.' };

const scene = (asks: (Question | undefined)[]): Scene => ({
  cols: 8,
  rows: 1,
  steps: asks.map((ask) => ({ title: 't', body: '', blocks: [b('t1', 0.14, '100'), b('t4', 3.14, '180')], ask })),
});

describe('naming blocks', () => {
  it('numbers tiles row by row on a default floor', () => {
    expect(tileOf(scene([]), { x: 0.14, y: 0.14 })).toBe(1);
    expect(tileOf(scene([]), { x: 3.14, y: 0.14 })).toBe(4);
  });

  it('gives no tile off the floor or on a floor with its own labels', () => {
    expect(tileOf(scene([]), { x: 2.2, y: -1.7 })).toBeUndefined();
    const labelled: Scene = { floors: [{ x: 0, y: 0, cols: 2, rows: 1, colLabels: ['+0', '+1'] }], steps: [] };
    expect(tileOf(labelled, { x: 0.14, y: 0.14 })).toBeUndefined();
  });

  it('names a block by its label and tile, never its kind', () => {
    expect(blockName(scene([]), b('t1', 0.14, '100'))).toBe('Block 100 on tile 1');
    expect(blockName(scene([]), { id: 'txA', x: 2.2, y: -1.7, label: 'A · 741' })).toBe('Block A · 741');
    expect(blockName(scene([]), { id: 'txA', x: 2.2, y: -1.7 })).toBe('Block txA');
  });
});

describe('answers', () => {
  it('checks a choice by index and a pick by block id', () => {
    expect(isRight(choose, 1)).toBe(true);
    expect(isRight(choose, 0)).toBe(false);
    expect(isRight(pick, 't1')).toBe(true);
    expect(isRight(pick, 't4')).toBe(false);
  });

  it('spells the right answer out', () => {
    const s = scene([undefined, choose, pick]);
    expect(answerHtml(choose, s, 1)).toBe('B: Stamps its xmax');
    expect(answerHtml(pick, s, 2)).toBe('Block 100 on tile 1');
  });

  it('writes the feedback line', () => {
    const s = scene([undefined, choose]);
    expect(feedbackHtml(choose, true, s, 1)).toBe('Right. It stamps <code>xmax</code> and writes a new version.');
    expect(feedbackHtml(choose, false, s, 1)).toBe(
      'Not quite: the answer is B: Stamps its xmax. It stamps <code>xmax</code> and writes a new version.',
    );
  });

  it('escapes block labels in HTML', () => {
    const s: Scene = { cols: 2, rows: 1, steps: [{ title: '', body: '', blocks: [b('x', 0.14, '<1')] }] };
    expect(answerHtml({ ...pick, answer: 'x' }, s, 1)).toBe('Block &lt;1 on tile 1');
  });

  it('lists the steps that ask', () => {
    expect(questionSteps(scene([undefined, choose, undefined, pick]))).toEqual([1, 3]);
  });
});

describe('questionProblems', () => {
  it('accepts well-formed questions', () => {
    expect(questionProblems(scene([undefined, choose, pick]))).toEqual([]);
  });

  it('rejects a question on the first step', () => {
    expect(questionProblems(scene([choose]))).toContain('step 1: the first step cannot have a question');
  });

  it('rejects bad choices', () => {
    const one = { ...choose, options: ['Only'], answer: 0 };
    const out = { ...choose, answer: 2 };
    const dup = { ...choose, options: ['Same', 'Same'] };
    const stop = { ...choose, options: ['Ends here.', 'Two'] };
    expect(questionProblems(scene([undefined, one]))).toContain('step 2: a choose question needs 2 to 4 options');
    expect(questionProblems(scene([undefined, out]))).toContain('step 2: the answer is not one of the options');
    expect(questionProblems(scene([undefined, dup]))).toContain('step 2: options repeat');
    expect(questionProblems(scene([undefined, stop]))).toContain('step 2: options do not end with a full stop');
  });

  it("rejects a pick whose block is not on the previous step's stage", () => {
    expect(questionProblems(scene([undefined, { ...pick, answer: 'nope' }]))).toContain(
      "step 2: the answer is not a block on the previous step's stage",
    );
    expect(questionProblems(scene([undefined, { ...pick, options: ['a', 'b'] }]))).toContain(
      'step 2: a pick question has no options',
    );
  });

  it('holds questions to the house writing rules', () => {
    const em = { ...choose, prompt: 'What <em>really</em> happens?' };
    const bang = { ...choose, explain: 'It stamps xmax!' };
    const code = { ...choose, prompt: 'Is <code>a != b</code> true?' };
    const hype = { ...choose, explain: 'A powerful trick.' };
    const long = { ...choose, explain: Array(41).fill('word').join(' ') };
    expect(questionProblems(scene([undefined, em]))[0]).toMatch(/only <code> markup/);
    expect(questionProblems(scene([undefined, bang]))[0]).toMatch(/no exclamation marks/);
    expect(questionProblems(scene([undefined, code]))).toEqual([]);
    expect(questionProblems(scene([undefined, hype]))[0]).toMatch(/hype word/);
    expect(questionProblems(scene([undefined, long]))).toContain('step 2: the explanation is over 40 words');
  });
});
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `npx vitest run tests/unit/question.test.ts`
Expected: FAIL, `Failed to resolve import "@/lib/iso/question"`.

- [ ] **Step 4: Write the helpers**

Create `src/lib/iso/question.ts`:

```ts
import { floorsOf } from './stage';
import type { Block, Question, Scene } from './types';

/**
 * Pure helpers for lesson questions (see Question in ./types): naming blocks without giving the answer away,
 * spelling out the right answer, and the checks tests/unit/lessons.test.ts runs on every lesson.
 */

export const LETTERS = ['A', 'B', 'C', 'D'];

/** 0-based indexes of the steps that ask a question. */
export const questionSteps = (scene: Scene) => scene.steps.flatMap((s, i) => (s.ask ? [i] : []));

/**
 * The tile (1-based, row by row) a block stands on, as the floor's face numbers show it. Undefined off every floor,
 * and on floors that print their own labels or no numbers.
 */
export function tileOf(scene: Scene, b: Pick<Block, 'x' | 'y'>): number | undefined {
  for (const f of floorsOf(scene)) {
    const col = Math.floor(b.x - f.x);
    const row = Math.floor(b.y - f.y);
    if (col < 0 || row < 0 || col >= f.cols || row >= f.rows) continue;
    if (f.numbers === false || f.colLabels || f.rowLabels) return undefined;
    return row * f.cols + col + 1;
  }
  return undefined;
}

/** What a pickable block is called: its label (else its id) and its tile. Never its kind, which is the answer. */
export function blockName(scene: Scene, b: Pick<Block, 'id' | 'x' | 'y' | 'label'>) {
  const tile = tileOf(scene, b);
  return `Block ${b.label || b.id}${tile ? ` on tile ${tile}` : ''}`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const isRight = (q: Question, value: number | string) => value === q.answer;

/** The right answer as HTML: "B: <option>" or the block's name. `n` is the step the question leads into. */
export function answerHtml(q: Question, scene: Scene, n: number): string {
  if (q.kind === 'choose') {
    const i = Number(q.answer);
    return `${LETTERS[i]}: ${q.options?.[i] ?? ''}`;
  }
  const b = scene.steps[n - 1]?.blocks.find((x) => x.id === q.answer);
  return escapeHtml(b ? blockName(scene, b) : String(q.answer));
}

/** The line shown above the step after an answer. */
export const feedbackHtml = (q: Question, right: boolean, scene: Scene, n: number) =>
  right ? `Right. ${q.explain}` : `Not quite: the answer is ${answerHtml(q, scene, n)}. ${q.explain}`;

const HYPE = /\b(powerful|seamless(ly)?|unlock(s|ed)?|dive into|under the hood)\b/i;
const NOT_CODE_TAG = /<(?!\/?code>)[^>]*>/;
const withoutCode = (html: string) => html.replace(/<code>[\s\S]*?<\/code>/g, '');
const wordCount = (html: string) => html.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;

/** Everything wrong with a scene's questions, as sentences. Empty when they are fine. */
export function questionProblems(scene: Scene): string[] {
  const out: string[] = [];
  scene.steps.forEach((step, i) => {
    const q = step.ask;
    if (!q) return;
    const at = `step ${i + 1}`;
    if (i === 0) out.push(`${at}: the first step cannot have a question`);
    if (!q.prompt.trim() || !q.explain.trim()) out.push(`${at}: prompt and explanation must not be empty`);
    for (const t of [q.prompt, q.explain, ...(q.options ?? [])]) {
      if (NOT_CODE_TAG.test(t)) out.push(`${at}: only <code> markup is allowed: ${t}`);
      if (withoutCode(t).includes('!')) out.push(`${at}: no exclamation marks: ${t}`);
      if (HYPE.test(withoutCode(t))) out.push(`${at}: hype word: ${t}`);
    }
    if (wordCount(q.explain) > 40) out.push(`${at}: the explanation is over 40 words`);
    if (q.kind === 'choose') {
      const opts = q.options ?? [];
      if (opts.length < 2 || opts.length > 4) out.push(`${at}: a choose question needs 2 to 4 options`);
      if (new Set(opts).size !== opts.length) out.push(`${at}: options repeat`);
      if (opts.some((o) => /\.\s*$/.test(o))) out.push(`${at}: options do not end with a full stop`);
      const a = q.answer;
      if (typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a >= opts.length)
        out.push(`${at}: the answer is not one of the options`);
    } else {
      if (q.options) out.push(`${at}: a pick question has no options`);
      const before = scene.steps[i - 1]?.blocks.map((b) => b.id) ?? [];
      if (typeof q.answer !== 'string' || !before.includes(q.answer))
        out.push(`${at}: the answer is not a block on the previous step's stage`);
    }
  });
  return out;
}
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run tests/unit/question.test.ts`
Expected: PASS, every test.

- [ ] **Step 6: Make the lesson-data checker use it**

In `tests/unit/lessons.test.ts`, add the import:

```ts
import { questionProblems } from '@/lib/iso/question';
```

and, inside the `describe.each(allLessons()…)` block after `'has 6 to 10 steps'`, add:

```ts
    it('asks only well-formed questions', () => {
      expect(questionProblems(lesson.scene)).toEqual([]);
    });
```

- [ ] **Step 7: Run the unit suite and the type check**

Run: `npm test && npm run check`
Expected: all unit tests PASS (no lesson has questions yet), `astro check` reports 0 errors.

- [ ] **Step 8: Commit**

```bash
npm run format
git add src/lib/iso/types.ts src/lib/iso/question.ts tests/unit/question.test.ts tests/unit/lessons.test.ts
git commit -m "Add the lesson question type, its helpers and the lesson checks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Answer store

**Files:**

- Create: `src/lib/quiz.ts`
- Test: `tests/unit/quiz.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/quiz.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAnswers, QUIZ_EVENT, readQuiz, saveAnswer, scoreOf } from '@/lib/quiz';

const KEY = 'system-guru:quiz:v1';

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

let storage: ReturnType<typeof fakeStorage>;
let events: number;

beforeEach(() => {
  storage = fakeStorage();
  events = 0;
  const win = new EventTarget();
  win.addEventListener(QUIZ_EVENT, () => events++);
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', win);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('quiz store', () => {
  it('is empty with nothing saved', () => {
    expect(readQuiz()).toEqual({});
  });

  it('saves answers per lesson and step, the latest one winning', () => {
    saveAnswer('postgres/wal', 2, false);
    saveAnswer('postgres/wal', 5, true);
    saveAnswer('postgres/wal', 2, true);
    expect(readQuiz()).toEqual({ 'postgres/wal': { '2': true, '5': true } });
    expect(events).toBe(3);
  });

  it('scores only the steps that ask now', () => {
    saveAnswer('postgres/wal', 2, true);
    saveAnswer('postgres/wal', 5, false);
    saveAnswer('postgres/wal', 7, true); // a question since removed from the lesson
    expect(scoreOf(readQuiz(), 'postgres/wal', [2, 5, 6])).toEqual({ right: 1, answered: 2, questions: 3 });
    expect(scoreOf(readQuiz(), 'postgres/toast', [1, 4])).toEqual({ right: 0, answered: 0, questions: 2 });
  });

  it('clears one lesson, or every lesson of a course', () => {
    saveAnswer('postgres/wal', 2, true);
    saveAnswer('postgres/toast', 1, true);
    saveAnswer('redis/expiry', 3, true);
    clearAnswers('postgres/wal');
    expect(Object.keys(readQuiz())).toEqual(['postgres/toast', 'redis/expiry']);
    clearAnswers('postgres/');
    expect(Object.keys(readQuiz())).toEqual(['redis/expiry']);
  });

  it('ignores data that is not its own', () => {
    storage.setItem(KEY, JSON.stringify({ a: { '1': true, x: true, '2': 'yes' }, b: [true], c: null }));
    expect(readQuiz()).toEqual({ a: { '1': true } });
    storage.setItem(KEY, '{not json');
    expect(readQuiz()).toEqual({});
  });

  it('survives storage that throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(readQuiz()).toEqual({});
    expect(() => saveAnswer('postgres/wal', 1, true)).not.toThrow();
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/quiz.test.ts`
Expected: FAIL, `Failed to resolve import "@/lib/quiz"`.

- [ ] **Step 3: Write the store**

Create `src/lib/quiz.ts`:

```ts
/**
 * Answers to lesson questions, kept in localStorage on the reader's device beside reading progress (../progress),
 * which this module never touches. One entry per lesson, keyed "<course>/<slug>": step index (as a string) → right
 * or wrong, the latest answer only. Every write dispatches QUIZ_EVENT on window; the storage event covers other tabs.
 */
import { SITE } from '../site';

const KEY = `${SITE.storagePrefix}:quiz:v1`;
export const QUIZ_EVENT = `${SITE.storagePrefix}:quiz`;

export type QuizStore = Record<string, Record<string, boolean>>;

export interface Score {
  right: number;
  answered: number;
  questions: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const parse = (raw: string): QuizStore => {
  const parsed: unknown = JSON.parse(raw);
  if (!isObject(parsed)) return {};
  const out: QuizStore = {};
  for (const [key, answers] of Object.entries(parsed)) {
    if (!isObject(answers)) continue;
    const kept = Object.fromEntries(
      Object.entries(answers).filter(([step, right]) => /^\d+$/.test(step) && typeof right === 'boolean'),
    ) as Record<string, boolean>;
    if (Object.keys(kept).length) out[key] = kept;
  }
  return out;
};

/** Every saved answer. Empty when storage is unavailable or the data is not ours. */
export function readQuiz(): QuizStore {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parse(raw) : {};
  } catch {
    return {};
  }
}

function write(store: QuizStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Storage full or blocked: answers just are not kept.
  }
  window.dispatchEvent(new CustomEvent(QUIZ_EVENT));
}

/** Record the reader's answer to the question before step `step` (0-based) of lesson `key`. */
export function saveAnswer(key: string, step: number, right: boolean) {
  const store = readQuiz();
  store[key] = { ...store[key], [String(step)]: right };
  write(store);
}

/** The lesson's score over the steps that ask now (`steps`, from questionSteps). */
export function scoreOf(store: QuizStore, key: string, steps: number[]): Score {
  const answers = store[key] ?? {};
  const given = steps.filter((s) => String(s) in answers);
  return { right: given.filter((s) => answers[String(s)]).length, answered: given.length, questions: steps.length };
}

/** Forget one lesson's answers ("postgres/wal") or a whole course's ("postgres/", ending in a slash). */
export function clearAnswers(prefix: string) {
  const store = readQuiz();
  const gone = (k: string) => k === prefix || (prefix.endsWith('/') && k.startsWith(prefix));
  write(Object.fromEntries(Object.entries(store).filter(([k]) => !gone(k))));
}

/** Call `fn` now and whenever answers change, in this tab or another one. */
export function watchQuiz(fn: (store: QuizStore) => void) {
  const run = () => fn(readQuiz());
  run();
  window.addEventListener(QUIZ_EVENT, run);
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) run();
  });
}
```

- [ ] **Step 4: Run them to see them pass**

Run: `npx vitest run tests/unit/quiz.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
npm run format
git add src/lib/quiz.ts tests/unit/quiz.test.ts
git commit -m "Add the store for lesson answers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The first lesson's questions

The player work in Tasks 4–5 is tested end to end on `update-writes-new-row`, so it gets its questions first.
Do **not** put a question on its step 2: `a11y.spec.ts` presses → from step 1 and expects step 2.

**Files:**

- Modify: `src/courses/postgres/update-writes-new-row.ts` (step 3 "UPDATE writes a whole new version", step 5
  "COMMIT moves nothing")

- [ ] **Step 1: Add the choose question to step 3**

In the step object whose `title` is `'UPDATE writes a whole new version'`, after `code: …,` add:

```ts
        ask: {
          kind: 'choose',
          prompt: 'Session A runs <code>UPDATE accounts SET balance = 180 WHERE id = 1</code>. What happens on the page?',
          options: [
            'PostgreSQL overwrites 100 with 180 in the same row version',
            'The old version gets <code>xmax = 741</code> and a new version with 180 is written',
            'The old version is erased and the new one takes its place at pointer 1',
          ],
          answer: 1,
          explain:
            'PostgreSQL never changes a row version in place: it stamps the old one with <code>xmax</code> and writes a complete new version into free space.',
        },
```

- [ ] **Step 2: Add the pick question to step 5**

In the step object whose `title` is `'COMMIT moves nothing'`, after `code: …,` add:

```ts
        ask: {
          kind: 'pick',
          prompt: 'Session A commits. Which row version can no new snapshot see after that?',
          answer: 't1',
          explain:
            'Once 741 has committed, the version it stamped with <code>xmax</code> is dead, and new snapshots read 180 at pointer 4 instead.',
        },
```

Check both against the sources the lesson already cites (`mvcc-intro.html`, `transaction-id.html`, the system
columns page): an UPDATE inserts a new version and sets `xmax` on the old one; after the updater commits, the old
version is invisible to new snapshots. True for PostgreSQL 13 to 18, the lesson's range.

- [ ] **Step 3: Run the checks**

Run: `npx vitest run tests/unit/lessons.test.ts -t update-writes-new-row`
Expected: PASS, including "asks only well-formed questions".

- [ ] **Step 4: Commit**

```bash
npm run format
git add src/courses/postgres/update-writes-new-row.ts
git commit -m "Ask two questions in Why UPDATE writes a new row

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Pick mode on the stage

**Files:**

- Modify: `src/lib/iso/stage.ts` (class `IsoStage`: fields, constructor, new method)
- Modify: `src/styles/iso.css` (after the focus-ring rules, before `/* Links between blocks */`)

- [ ] **Step 1: Add the method and its handlers**

In `IsoStage`, after `current = -1;` add the fields:

```ts
  /** Set while the reader is asked to pick a block: called with the picked block's id. */
  private onPick: ((id: string) => void) | null = null;
  private pickNamer: ((id: string) => string) | null = null;
  /** The svg's own role and name, put back when picking ends. */
  private ownRole: string | null = null;
  private ownLabel: string | null = null;
```

At the end of the constructor add:

```ts
    // Pick mode: one listener for every block. Labels have pointer-events: none, so a click on a flat label
    // reaches the block under it.
    svg.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<SVGGElement>('.iso-blocks [data-id]')?.dataset.id;
      if (this.onPick && id) this.onPick(id);
    });
    svg.addEventListener('keydown', (e) => {
      const id = (e.target as Element).closest<SVGGElement>('.iso-blocks [data-id]')?.dataset.id;
      if (!this.onPick || !id || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      this.onPick(id);
    });
```

After `go(…) { … }` add:

```ts
  /**
   * Turn the blocks on stage into buttons (pick mode) or back. `name` gives each block's accessible name, which
   * must not say its kind. The svg stops being one image while picking, so its blocks can be named.
   */
  setPickable(on: false): void;
  setPickable(on: true, onPick: (id: string) => void, name: (id: string) => string): void;
  setPickable(on: boolean, onPick?: (id: string) => void, name?: (id: string) => string) {
    if (on && !this.onPick) {
      this.ownRole = this.svg.getAttribute('role');
      this.ownLabel = this.svg.getAttribute('aria-label');
      this.svg.setAttribute('role', 'group');
      this.svg.setAttribute('aria-label', 'Stage: pick a block');
    } else if (!on && this.onPick) {
      for (const [attr, v] of [
        ['role', this.ownRole],
        ['aria-label', this.ownLabel],
      ] as const) {
        if (v === null) this.svg.removeAttribute(attr);
        else this.svg.setAttribute(attr, v);
      }
    }
    this.onPick = on ? (onPick ?? null) : null;
    this.pickNamer = on ? (name ?? null) : null;
    this.svg.classList.toggle('is-picking', on);
    for (const node of this.nodes.values()) {
      if (on) {
        node.g.setAttribute('role', 'button');
        node.g.setAttribute('tabindex', '0');
        node.g.setAttribute('aria-label', this.pickNamer?.(node.s.id) ?? node.s.id);
      } else {
        for (const attr of ['role', 'tabindex', 'aria-label']) node.g.removeAttribute(attr);
      }
    }
  }
```

- [ ] **Step 2: Style pick mode**

In `src/styles/iso.css`, before `/* Links between blocks */`, add:

```css
/* Pick mode (a "click the block" question): every block is a button. Hover and keyboard focus light its ring in
   the accent colour; a press nudges it down. */
.iso.is-picking .iso-blocks .iso-block {
  cursor: pointer;
  outline: none;
}
.iso.is-picking .iso-blocks .iso-block:is(:hover, :focus-visible) .iso-ring {
  animation: none;
  opacity: 1;
  stroke: var(--accent);
  stroke-width: 2.5;
}
.iso.is-picking .iso-blocks .iso-block:active .iso-body {
  transform: translateY(1px);
}
```

- [ ] **Step 3: Type check**

Run: `npm run check`
Expected: 0 errors. (Behaviour is tested end to end in Task 6, once the player uses it.)

- [ ] **Step 4: Commit**

```bash
npm run format
git add src/lib/iso/stage.ts src/styles/iso.css
git commit -m "Let the stage turn its blocks into buttons for pick questions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The player asks

**Files:**

- Modify: `src/components/lesson/LessonPlayer.astro` (template after `</div>` of `.narrative`; styles)
- Modify: `src/lib/iso/player.ts`

- [ ] **Step 1: Add the template**

In `LessonPlayer.astro`, directly after the closing `</div>` of `<div class="narrative" data-narrative>`, add:

```astro
    {
      /* Cloned by player.ts when a step asks a question (see Question in lib/iso/types.ts). A <template> renders
         nothing, so a lesson looks exactly as before until the reader meets a question. */
    }
    <template data-question-tpl>
      <div class="question" data-q-panel>
        <p class="question__kicker" data-q-kicker></p>
        <h2 class="question__prompt" tabindex="-1" data-q-prompt></h2>
        <p class="question__hint" data-q-hint></p>
        <ol class="question__options" data-q-options></ol>
        <button class="question__skip" type="button" data-q-skip>Show me</button>
      </div>
      <p class="feedback" tabindex="-1" data-q-feedback>
        <Icon name="check" class="feedback__icon feedback__icon--right" />
        <Icon name="x" class="feedback__icon feedback__icon--wrong" />
        <span data-q-feedback-text></span>
      </p>
    </template>
```

- [ ] **Step 2: Style it**

In the same file's `<style>`, after the `.step-body` rules (before `.controls`), add. The panel and feedback are
cloned and partly built by script, so every selector is `:global` under `.player`:

```css
  /* A question, in place of the step text while it is asked. */
  .player :global(.question) {
    display: grid;
    gap: var(--space-4);
    min-height: 340px;
    align-content: start;
  }
  .player :global(.question__kicker) {
    font: 500 var(--step--1)/1.4 var(--font-mono);
    color: var(--accent);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .player :global(.question__prompt) {
    font-size: var(--step-2);
    letter-spacing: -0.015em;
  }
  .player :global(:is(.question__prompt, .feedback):focus) {
    outline: none;
  }
  .player :global(.question__hint) {
    color: var(--text-muted);
  }
  .player :global(.question__options) {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .player :global(.question__option) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--space-3);
    align-items: baseline;
    width: 100%;
    min-height: 44px;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--r-1);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color var(--t-fast),
      box-shadow var(--t-fast),
      transform var(--t-fast) var(--ease-out);
  }
  .player :global(.question__option:hover) {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .player :global(.question__option:active) {
    transform: translateY(1px);
  }
  .player :global(.question__letter) {
    font: 600 0.8125rem/1 var(--font-mono);
    color: var(--accent);
  }
  .player :global(.question__skip) {
    justify-self: end;
    min-height: 44px;
    padding: 0 var(--space-3);
    border: 0;
    background: none;
    color: var(--text-muted);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
    transition: color var(--t-fast);
  }
  .player :global(.question__skip:hover) {
    color: var(--text);
  }
  .player :global(.question__skip:active) {
    transform: translateY(1px);
  }
  /* After an answer: one line above the step, until the reader leaves the step. */
  .player :global(.feedback) {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
    padding: var(--space-3) var(--space-4);
    border-left: 2px solid var(--accent);
    border-radius: var(--r-1);
    background: var(--surface);
    color: var(--text);
  }
  .player :global(.feedback[data-feedback='wrong']) {
    border-left-color: var(--warn);
  }
  .player :global(.feedback__icon) {
    flex: none;
    align-self: center;
  }
  .player :global(.feedback__icon--right) {
    color: var(--accent);
  }
  .player :global(.feedback__icon--wrong) {
    color: var(--warn);
  }
  .player :global(.feedback[data-feedback='right'] .feedback__icon--wrong),
  .player :global(.feedback[data-feedback='wrong'] .feedback__icon--right) {
    display: none;
  }
```

and inside the existing `@media (max-width: 1023px)` block, after the `.narrative { order: 2; … }` rule, add:

```css
    .player :global(.question) {
      order: 2;
      min-height: 0;
    }
```

- [ ] **Step 3: Teach the player to ask**

In `src/lib/iso/player.ts`:

Change the imports at the top to:

```ts
import { lessonProgress, saveStep } from '../progress';
import { saveAnswer } from '../quiz';
import { CODE_LABEL, CODE_NOUN, highlightCode } from '../code';
import { STATE_LABEL } from './labels';
import { LETTERS, blockName, feedbackHtml, isRight } from './question';
import { IsoStage } from './stage';
import type { InspectorRow, Question, Scene } from './types';
```

Add to the doc comment's hook list, after `data-steps-fold`:

```ts
 *   data-question-tpl     <template> with the question panel and the feedback line (lessons only)
```

In the `ui` object add:

```ts
    questionTpl: $<HTMLTemplateElement>('[data-question-tpl]'),
```

After `let playing = false;` add:

```ts
  /** The open question: the step it leads into, and its panel. Only lessons (data-lesson) ask. */
  let asking: { n: number; q: Question; panel: HTMLElement } | null = null;
```

At the very start of `show(i, opts)`, before `i = Math.max(…)`, add:

```ts
    closeQuestion();
```

and directly after the `if (i === current) return;` line add:

```ts
    root.querySelector('.feedback')?.remove();
```

Replace the whole `const step = (delta: number) => { … };` with:

```ts
  const step = (delta: number) => {
    const n = current + delta;
    if (loop) show((n + total) % total);
    else show(n);
  };

  /** One step on (Next, →, the play timer): ask first when that step has a question. Again while asking skips it. */
  function forward() {
    if (asking) return skip();
    const n = current + 1;
    const q = slug && n < total ? scene.steps[n].ask : undefined;
    if (q) ask(n, q);
    else step(1);
  }

  function closeQuestion() {
    if (!asking) return;
    asking.panel.remove();
    if (ui.narrative) ui.narrative.hidden = false;
    stage.setPickable(false);
    asking = null;
  }

  function skip() {
    if (!asking) return;
    const { n } = asking;
    show(n);
  }

  function answer(value: number | string) {
    if (!asking) return;
    const { n, q } = asking;
    const right = isRight(q, value);
    if (slug) saveAnswer(slug, n, right);
    show(n);
    const fb = ui.questionTpl?.content.querySelector('[data-q-feedback]')?.cloneNode(true) as HTMLElement | undefined;
    const text = fb?.querySelector('[data-q-feedback-text]');
    if (!fb || !text || !ui.narrative) return;
    fb.dataset.feedback = right ? 'right' : 'wrong';
    text.innerHTML = feedbackHtml(q, right, scene, n);
    ui.narrative.prepend(fb);
    // The answer button is gone with its panel: put focus where the reader reads on.
    fb.focus();
  }

  function ask(n: number, q: Question) {
    setPlaying(false);
    const panel = ui.questionTpl?.content.querySelector('[data-q-panel]')?.cloneNode(true) as HTMLElement | undefined;
    if (!panel || !ui.narrative) return step(1);
    const $q = <T extends Element>(sel: string) => panel.querySelector<T>(sel)!;
    $q('[data-q-kicker]').textContent = `Question · before step ${n + 1}`;
    $q('[data-q-prompt]').innerHTML = q.prompt;
    const options = $q<HTMLOListElement>('[data-q-options]');
    const hint = $q<HTMLElement>('[data-q-hint]');
    if (q.kind === 'choose') {
      hint.remove();
      (q.options ?? []).forEach((html, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'question__option';
        const letter = document.createElement('span');
        letter.className = 'question__letter';
        letter.textContent = LETTERS[i];
        const words = document.createElement('span');
        words.innerHTML = html;
        button.append(letter, words);
        button.addEventListener('click', () => answer(i));
        const li = document.createElement('li');
        li.append(button);
        options.append(li);
      });
    } else {
      options.remove();
      hint.textContent = `${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} a block on the stage.`;
      const before = new Map(scene.steps[n - 1].blocks.map((b) => [b.id, b]));
      stage.setPickable(true, answer, (id) => {
        const b = before.get(id);
        return b ? blockName(scene, b) : id;
      });
    }
    $q('[data-q-skip]').addEventListener('click', skip);
    ui.narrative.hidden = true;
    ui.narrative.before(panel);
    asking = { n, q, panel };
    $q<HTMLElement>('[data-q-prompt]').focus();
  }

  // Esc closes an open question and leaves the step where it was (in the panel or on a pickable block).
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !asking) return;
    e.stopPropagation();
    closeQuestion();
    ui.next?.focus();
  });
```

In `restartTimer`, replace `step(1);` inside `timer.onfinish` with `forward();`.

In the `ui.next` click listener, replace `step(1);` with `forward();`.

In the keyboard handler, replace the `ArrowRight` branch's `step(1);` with `forward();`.

In the autoplay `IntersectionObserver` callback, change the condition to:

```ts
      if (entry.isIntersecting && !root.hasAttribute('data-user-paused') && !asking) setPlaying(true);
```

- [ ] **Step 4: Type check and build**

Run: `npm run check && npm run build`
Expected: 0 errors; the build finishes.

- [ ] **Step 5: Try it in the browser**

Start the dev server with `preview_start` (configuration from `.claude/launch.json`), open
`/postgres/update-writes-new-row/#step-2`, press Next: the question shows in place of the step text; pick the
second option: step 3 plays with "Right." above it. Open `#step-4`, press Next, click the block labelled 100 on
tile 1: step 5 plays with "Right.". Check at 1440 and 375 wide, in dark and light.

- [ ] **Step 6: Commit**

```bash
npm run format
git add src/components/lesson/LessonPlayer.astro src/lib/iso/player.ts
git commit -m "Ask lesson questions in the player before the step they lead into

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: End-to-end tests for asking

**Files:**

- Create: `tests/e2e/questions.spec.ts`

- [ ] **Step 1: Write the tests**

Create `tests/e2e/questions.spec.ts`:

```ts
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Lesson questions (Question in src/lib/iso/types.ts). update-writes-new-row asks a choose question before step 3
 * (answer B) and a pick question before step 5 (answer: the block labelled 100 on tile 1).
 */
const lesson = '/postgres/update-writes-new-row/';

const open = async (page: Page, step: number) => {
  await page.goto(`${lesson}#step-${step}`);
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
};
const index = (page: Page) => page.locator('[data-step-index]').first();
const next = (page: Page) => page.getByRole('button', { name: /Next step/ });
const panel = (page: Page) => page.locator('.question');
const feedback = (page: Page) => page.locator('.feedback');

test('Next asks before a step with a question, and a right answer plays the step', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText('Question · before step 3');
  await expect(panel(page).getByRole('heading')).toBeFocused();
  await expect(page.locator('[data-narrative]')).toBeHidden();
  await expect(index(page)).toHaveText('Step 2 of 8');

  await panel(page).getByRole('button', { name: /xmax = 741/ }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(feedback(page)).toHaveAttribute('data-feedback', 'right');
  await expect(feedback(page)).toContainText(/^\s*Right\./);
  await expect(feedback(page)).toBeFocused();
});

test('a wrong answer names the right one', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page).getByRole('button', { name: /overwrites 100/ }).click();
  await expect(feedback(page)).toHaveAttribute('data-feedback', 'wrong');
  await expect(feedback(page)).toContainText('Not quite: the answer is B: The old version gets xmax = 741');
});

test('the feedback goes when the reader leaves the step', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page).getByRole('button', { name: /xmax = 741/ }).click();
  await next(page).click();
  await expect(index(page)).toHaveText('Step 4 of 8');
  await expect(feedback(page)).toHaveCount(0);
});

test('Show me plays the step without feedback, and so does Next while asking', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page).getByRole('button', { name: 'Show me' }).click();
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(feedback(page)).toHaveCount(0);

  await open(page, 2);
  await next(page).click();
  await next(page).click();
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(panel(page)).toHaveCount(0);
});

test('Prev, the step bar and Esc leave the question without answering', async ({ page }, info) => {
  await open(page, 2);
  await next(page).click();
  await page.getByRole('button', { name: 'Previous step' }).click();
  await expect(index(page)).toHaveText('Step 1 of 8');
  await expect(panel(page)).toHaveCount(0);

  await open(page, 2);
  await next(page).click();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 2 of 8');
  await expect(next(page)).toBeFocused();

  // The step bar is hidden below 640px.
  if (info.project.name.startsWith('mobile')) return;
  await next(page).click();
  await page.getByRole('navigation', { name: 'Steps' }).getByRole('link', { name: /^Step 5:/ }).click();
  await expect(index(page)).toHaveText('Step 5 of 8');
  await expect(panel(page)).toHaveCount(0);
});

test('a link to a step opens it without asking', async ({ page }) => {
  await open(page, 3);
  await expect(index(page)).toHaveText('Step 3 of 8');
  await expect(panel(page)).toHaveCount(0);
});

test('a pick question turns the blocks into buttons, and Enter picks one', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  await expect(panel(page)).toContainText(/(Click|Tap) a block on the stage\./);
  const stage = page.locator('svg[data-stage]');
  await expect(stage).toHaveAttribute('role', 'group');
  const block = stage.getByRole('button', { name: 'Block 100 on tile 1' });
  await block.focus();
  await page.keyboard.press('Enter');
  await expect(index(page)).toHaveText('Step 5 of 8');
  await expect(feedback(page)).toHaveAttribute('data-feedback', 'right');
  await expect(stage).toHaveAttribute('role', 'img');
  await expect(stage.getByRole('button')).toHaveCount(0);
});

test('a wrong pick names the right block', async ({ page }) => {
  await open(page, 4);
  await next(page).click();
  await page.locator('svg[data-stage]').getByRole('button', { name: 'Block 180 on tile 4' }).click();
  await expect(feedback(page)).toContainText('Not quite: the answer is Block 100 on tile 1.');
});

test('playing stops at a question', async ({ page }) => {
  test.slow();
  await open(page, 2);
  const play = page.locator('.player [data-play]');
  await play.click();
  await expect(panel(page)).toBeVisible({ timeout: 10_000 });
  await expect(play).toHaveAttribute('aria-pressed', 'false');
});

test('no serious accessibility problems with a question open', async ({ page }) => {
  for (const step of [2, 4]) {
    await open(page, step);
    await next(page).click();
    await expect(panel(page)).toBeVisible();
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(serious, `step ${step}`).toEqual([]);
  }
});
```

- [ ] **Step 2: Run them**

Run: `npx playwright test tests/e2e/questions.spec.ts`
Expected: PASS on all four projects. If a test fails, fix the player (Task 5), not the test, unless the test
contradicts the spec.

- [ ] **Step 3: Run the rest of the end-to-end suite**

Run: `npm run test:e2e`
Expected: PASS with no screenshot or style diffs (the template renders nothing). Any diff is a bug in Tasks 4–5:
find it, never re-record.

- [ ] **Step 4: Commit**

```bash
npm run format
git add tests/e2e/questions.spec.ts
git commit -m "Test asking, answering and skipping lesson questions end to end

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Score in the finish panel

**Files:**

- Modify: `src/components/lesson/LessonEnd.astro`
- Test: `tests/e2e/questions.spec.ts`

- [ ] **Step 1: Write the failing test**

Append to `tests/e2e/questions.spec.ts`:

```ts
test('the finish panel shows the score, and Try again starts over', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await panel(page).getByRole('button', { name: /xmax = 741/ }).click();
  const score = page.locator('.finish__score');
  await expect(score).toHaveText(/^1 of 2 right · 1 skipped/);

  await open(page, 4);
  await next(page).click();
  await page.locator('svg[data-stage]').getByRole('button', { name: 'Block 180 on tile 4' }).click();
  await expect(score).toHaveText(/^1 of 2 right(?! ·)/);

  await score.getByRole('button', { name: 'Try again' }).click();
  await expect(score).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 1 of 8');
  await expect(page).toHaveURL(/#step-1$/);
});

test('the finish panel shows no score before any answer', async ({ page }) => {
  await open(page, 1);
  await expect(page.locator('.finish__score')).toHaveCount(0);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx playwright test tests/e2e/questions.spec.ts -g "finish panel" --project=desktop`
Expected: FAIL, `.finish__score` not found.

- [ ] **Step 3: Add the score**

In `LessonEnd.astro`, add to the frontmatter imports:

```ts
import { questionSteps } from '@/lib/iso/question';
```

and after `const moduleKeys = …;`:

```ts
const asks = questionSteps(lesson.scene);
```

Change `<div class="finish__keep">` to:

```astro
    <div
      class="finish__keep"
      data-quiz={asks.length ? progressKey(course.id, lesson.slug) : undefined}
      data-questions={asks.length ? JSON.stringify(asks) : undefined}
    >
```

In the `<script>`, add after the existing import:

```ts
  import { clearAnswers, scoreOf, watchQuiz } from '@/lib/quiz';
```

and at the end of the script:

```ts
  // "3 of 4 right · 1 skipped" under "What to keep", once a question in this lesson is answered. Built here, so the
  // panel is unchanged until then.
  const keep = document.querySelector<HTMLElement>('[data-quiz]');
  if (keep) {
    const key = keep.dataset.quiz ?? '';
    const steps: number[] = JSON.parse(keep.dataset.questions ?? '[]');
    let line: HTMLElement | null = null;
    let words: HTMLElement | null = null;
    watchQuiz((store) => {
      const s = scoreOf(store, key, steps);
      if (s.answered === 0) {
        line?.remove();
        line = null;
        return;
      }
      if (!line) {
        line = document.createElement('p');
        line.className = 'finish__score';
        words = document.createElement('span');
        const again = document.createElement('button');
        again.type = 'button';
        again.className = 'btn btn--ghost finish__again';
        again.textContent = 'Try again';
        again.addEventListener('click', () => {
          clearAnswers(key);
          history.replaceState(null, '', '#step-1');
          window.dispatchEvent(new HashChangeEvent('hashchange'));
          document.querySelector('.player')?.scrollIntoView({ block: 'start' });
        });
        line.append(words, again);
        keep.querySelector('.finish__head')?.after(line);
      }
      const skipped = s.questions - s.answered;
      if (words) words.textContent = `${s.right} of ${s.questions} right${skipped ? ` · ${skipped} skipped` : ''}`;
    });
  }
```

In the `<style>`, add (`:global` because the line is built by script):

```css
  .finish :global(.finish__score) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    align-items: center;
    margin-bottom: var(--space-4);
    font: 500 var(--step--1)/1.4 var(--font-mono);
    color: var(--text-2);
  }
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx playwright test tests/e2e/questions.spec.ts`
Expected: PASS on all four projects.

- [ ] **Step 5: Commit**

```bash
npm run format
git add src/components/lesson/LessonEnd.astro tests/e2e/questions.spec.ts
git commit -m "Show the lesson's question score in the finish panel, with Try again

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Score on the course page

**Files:**

- Modify: `src/components/course/LessonRow.astro`
- Modify: `src/pages/[course]/index.astro` (the `<script>` at the bottom)
- Test: `tests/e2e/questions.spec.ts`, `tests/e2e/fixtures.ts`

- [ ] **Step 1: Add a fixture that saves answers**

Append to `tests/e2e/fixtures.ts`:

```ts
/** Save question answers before the page loads: "<course>/<slug>" → step index → right. */
export async function seedAnswers(page: Page, answers: Record<string, Record<number, boolean>>) {
  await page.addInitScript((s) => localStorage.setItem('system-guru:quiz:v1', s), JSON.stringify(answers));
}
```

- [ ] **Step 2: Write the failing test**

Add `import { seedAnswers, seedProgress } from './fixtures';` to the imports of `tests/e2e/questions.spec.ts`
and append:

```ts
test('the course page shows a score beside a lesson with answers, and Reset clears it', async ({ page }) => {
  await seedProgress(page, { 'update-writes-new-row': { step: 7, total: 8, done: true } });
  await seedAnswers(page, { 'postgres/update-writes-new-row': { 2: true, 4: false } });
  await page.goto('/postgres/');
  const row = page.locator('[data-quiz-item="postgres/update-writes-new-row"]');
  const score = row.locator('.lessons__score');
  // "1/2" is drawn in an aria-hidden span; screen readers get the sentence in a .sr-only span instead.
  await expect(score.locator('[aria-hidden="true"]')).toHaveText('1/2');
  await expect(score.locator('.sr-only')).toHaveText('1 of 2 questions right');
  await expect(page.locator('.lessons__score')).toHaveCount(1);

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset progress' }).click();
  await expect(score).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('system-guru:quiz:v1'))).toBe('{}');
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `npx playwright test tests/e2e/questions.spec.ts -g "course page" --project=desktop`
Expected: FAIL, `[data-quiz-item=…]` not found.

- [ ] **Step 4: Mark rows that have questions**

In `LessonRow.astro`, add to the frontmatter:

```ts
import { questionSteps } from '@/lib/iso/question';
```

and after `const { course, lesson: l, n } = Astro.props;`:

```ts
const asks = questionSteps(l.scene);
```

Change `<li class="lessons__row">` to:

```astro
<li
  class="lessons__row"
  data-quiz-item={asks.length ? progressKey(course, l.slug) : undefined}
  data-questions={asks.length ? JSON.stringify(asks) : undefined}
>
```

In its `<style>`, add:

```css
  /* A third column only once a score is shown, so rows without answers keep today's layout. */
  .lessons__row:has(:global(.lessons__score)) {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }
  :global(.lessons__score) {
    font: 500 0.8125rem/1 var(--font-mono);
    color: var(--text-muted);
  }
```

- [ ] **Step 5: Write the score from the page script**

In `src/pages/[course]/index.astro`'s `<script>`, add the import:

```ts
  import { clearAnswers, scoreOf, watchQuiz } from '@/lib/quiz';
```

after `mountProgressMarks();` add:

```ts
  // "3/4" beside a lesson once any of its questions is answered; built here, so rows are unchanged until then.
  const quizRows = [...document.querySelectorAll<HTMLElement>('[data-quiz-item]')];
  watchQuiz((store) => {
    for (const row of quizRows) {
      const s = scoreOf(store, row.dataset.quizItem ?? '', JSON.parse(row.dataset.questions ?? '[]'));
      let el = row.querySelector<HTMLElement>('.lessons__score');
      if (s.answered === 0) {
        el?.remove();
        continue;
      }
      if (!el) {
        el = document.createElement('span');
        el.className = 'lessons__score';
        row.lastElementChild?.before(el);
      }
      const shown = document.createElement('span');
      shown.setAttribute('aria-hidden', 'true');
      shown.textContent = `${s.right}/${s.questions}`;
      const said = document.createElement('span');
      said.className = 'sr-only';
      said.textContent = `${s.right} of ${s.questions} questions right`;
      el.replaceChildren(shown, said);
    }
  });
```

and change the reset handler's body to clear both stores:

```ts
    if (confirm('Clear the saved progress for every lesson in this course? This cannot be undone.')) {
      clearProgress(prefix);
      clearAnswers(prefix);
    }
```

- [ ] **Step 6: Run the tests**

Run: `npx playwright test tests/e2e/questions.spec.ts tests/e2e/course-page.spec.ts tests/e2e/styles.spec.ts tests/e2e/visual.spec.ts`
Expected: PASS, and no baseline diff for any course page.

- [ ] **Step 7: Commit**

```bash
npm run format
git add src/components/course/LessonRow.astro "src/pages/[course]/index.astro" tests/e2e/fixtures.ts tests/e2e/questions.spec.ts
git commit -m "Show question scores on the course page; Reset progress clears them

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Questions without JavaScript

**Files:**

- Create: `src/components/lesson/StaticQuestion.astro`
- Modify: `src/components/lesson/LessonPlayer.astro` (the `<noscript class="static-steps">` list)
- Test: `tests/e2e/nojs.spec.ts`

- [ ] **Step 1: Write the failing test**

Append to `tests/e2e/nojs.spec.ts`:

```ts
test('without JavaScript a step with a question prints it, with the answer folded', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  const q = page.locator('#step-3 .static-q');
  await expect(q).toContainText('What happens on the page?');
  await expect(q.getByRole('listitem')).toHaveCount(3);
  const answer = q.locator('details');
  await expect(answer).not.toHaveAttribute('open', '');
  await answer.locator('summary').click();
  await expect(answer).toContainText('B: The old version gets xmax = 741');

  const pick = page.locator('#step-5 .static-q');
  await expect(pick.getByRole('listitem').filter({ hasText: 'Block 100 on tile 1' })).toHaveCount(1);
  await pick.locator('summary').click();
  await expect(pick.locator('details')).toContainText('Block 100 on tile 1');
  await expect(page.locator('#step-2 .static-q')).toHaveCount(0);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx playwright test tests/e2e/nojs.spec.ts -g "prints it" --project=desktop`
Expected: FAIL, `.static-q` not found.

- [ ] **Step 3: Write the component**

Create `src/components/lesson/StaticQuestion.astro`:

```astro
---
/**
 * A step's question in the no-JavaScript step list: the prompt, the choices (or, for a pick question, the blocks to
 * pick from, since there is no stage), and the answer folded in a disclosure.
 */
import { answerHtml, blockName } from '@/lib/iso/question';
import type { Question, Scene } from '@/lib/iso/types';

interface Props {
  q: Question;
  scene: Scene;
  /** 0-based index of the step the question leads into. */
  n: number;
}
const { q, scene, n } = Astro.props;
const before = scene.steps[n - 1]?.blocks ?? [];
---

<div class="static-q">
  <p class="static-q__kicker">Question · before step {n + 1}</p>
  <p class="static-q__prompt" set:html={q.prompt} />
  {
    q.kind === 'choose' ? (
      <ol class="static-q__options" type="A">
        {(q.options ?? []).map((o) => (
          <li set:html={o} />
        ))}
      </ol>
    ) : (
      <>
        <p>Pick one of these blocks on the stage:</p>
        <ul class="static-q__options">
          {before.map((b) => (
            <li>{blockName(scene, b)}</li>
          ))}
        </ul>
      </>
    )
  }
  <details class="static-q__answer">
    <summary>Answer</summary>
    <p set:html={`${answerHtml(q, scene, n)}. ${q.explain}`} />
  </details>
</div>

<style>
  .static-q {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-4);
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: var(--surface);
  }
  .static-q__kicker {
    font: 500 var(--step--1)/1.4 var(--font-mono);
    color: var(--accent);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .static-q__prompt {
    font-weight: 500;
    color: var(--text);
  }
  .static-q__options {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding-left: var(--space-6);
    color: var(--text-2);
  }
  .static-q__answer summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    color: var(--text-2);
  }
</style>
```

- [ ] **Step 4: Print it in the step list**

In `LessonPlayer.astro`, import it in the frontmatter:

```ts
import StaticQuestion from '@/components/lesson/StaticQuestion.astro';
```

and in the `<noscript class="static-steps">` list, directly after the `<p class="step-index">…</p>` of each
`static-step`, add:

```astro
              {s.ask && <StaticQuestion q={s.ask} scene={scene} n={i} />}
```

- [ ] **Step 5: Run the no-JS tests**

Run: `npx playwright test tests/e2e/nojs.spec.ts`
Expected: PASS on all four projects.

- [ ] **Step 6: Commit**

```bash
npm run format
git add src/components/lesson/StaticQuestion.astro src/components/lesson/LessonPlayer.astro tests/e2e/nojs.spec.ts
git commit -m "Print lesson questions with a folded answer when JavaScript is off

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Screenshots of an open question

**Files:**

- Modify: `tests/e2e/visual.spec.ts`
- New baselines: `tests/e2e/__screenshots__/<project>/question-choose.png`, `question-pick.png`

- [ ] **Step 1: Add the tests**

Append to `tests/e2e/visual.spec.ts`:

```ts
for (const q of [
  { name: 'question-choose', step: 2 },
  { name: 'question-pick', step: 4 },
]) {
  test(`looks the same: ${q.name}`, async ({ page }) => {
    await page.goto(`/postgres/update-writes-new-row/#step-${q.step}`);
    await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
    await page.getByRole('button', { name: /Next step/ }).click();
    await expect(page.locator('.question')).toBeVisible();
    if (q.step === 4)
      await page.locator('svg[data-stage]').getByRole('button', { name: 'Block 100 on tile 1' }).focus();
    await settle(page);
    await expect(page.locator('.player')).toHaveScreenshot(`${q.name}.png`);
  });
}
```

- [ ] **Step 2: Record the new baselines only**

Run: `npx playwright test tests/e2e/visual.spec.ts -g "same: question-" --update-snapshots`
Expected: 8 new PNGs (2 per project). Open each and check: options readable, 44px rows, focus ring on the
block labelled 100 in the pick shots, nothing clipped at 375 wide, both themes.

- [ ] **Step 3: Run the whole visual suite**

Run: `npx playwright test tests/e2e/visual.spec.ts tests/e2e/styles.spec.ts tests/e2e/stage.spec.ts`
Expected: PASS, no diff in any existing baseline.

- [ ] **Step 4: Commit**

```bash
git add tests/e2e/visual.spec.ts tests/e2e/__screenshots__
git commit -m "Add screenshots of an open choose and pick question

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Tasks 11–19: Questions for every PostgreSQL lesson

One task per module. Each lesson gets about 2 questions (`update-writes-new-row` already has its 2). The procedure
is the same for every task; the lessons differ.

| Task | Module      | Lessons (files in `src/courses/postgres/`)                                                                     |
| ---- | ----------- | -------------------------------------------------------------------------------------------------------------- |
| 11   | disk        | table-pages, vacuum-cleans-up, xid-wraparound, toast, row-layout                                               |
| 12   | indexes     | btree-levels, uuid-page-splits, index-only-scans, gin-index, brin-index, gist-exclusion, index-design          |
| 13   | planner     | row-estimates, join-strategies, explain-analyze, extended-statistics, work-mem, slow-queries                   |
| 14   | queries     | subqueries, ctes, recursive-ctes, window-functions, prepared-statements                                        |
| 15   | memory      | shared-buffers, wal, checkpoints, streaming-replication                                                        |
| 16   | locks       | row-locks, lock-queue, isolation-levels, deadlocks, savepoints                                                 |
| 17   | objects     | materialized-views, triggers, foreign-keys, upsert, sequences                                                  |
| 18   | scale       | partitioning, parallel-query, connection-pooling                                                               |
| 19   | ops         | backups-pitr, logical-replication, autovacuum-tuning, major-upgrades, roles-and-rls, monitoring                |

For each lesson in the task:

- [ ] **Step 1: Read the lesson** and list the steps where the next state can be predicted from what came before:
      a stamp that changes, a version a snapshot sees, a block that appears or goes, a lock that waits, a plan the
      planner picks.
- [ ] **Step 2: Write one choose question** (`kind: 'choose'`, 2–4 options, `answer` = index) on one such step,
      and **one pick question** (`kind: 'pick'`, `answer` = a block id present in the previous step) where the
      previous step's stage has a block that answers a real question ("which version does B see", "which page
      splits", "which row is locked"). If no stage state makes a fair pick question, write a second choose question
      instead. Never on step 1. Never about something no step explains. Wrong options must be wrong for every
      version in the lesson's `versions` range. Options have no full stop at the end. `explain` is one sentence,
      at most 40 words, that says why, in the lesson's own words. Shape, as in Task 3:

```ts
        ask: {
          kind: 'choose',
          prompt: '…?',
          options: ['…', '…', '…'],
          answer: 1,
          explain: '…',
        },
```

- [ ] **Step 3: Check every claim** in the prompt, the right answer and the explanation against the lesson's
      `further` links and the PostgreSQL docs page for each version in its range (`/docs/<version>/…`). If a claim
      holds only for some versions, change the question; never widen or narrow the lesson's `versions`.
- [ ] **Step 4: Run** `npx vitest run tests/unit/lessons.test.ts -t <slug>`: PASS.
- [ ] **Step 5: Look at both questions in the browser** (dev server, `/postgres/<slug>/#step-<n>` for the step
      before each question, then Next): the prompt fits, the options read well, a pick's right block is easy to
      find and its name ("Block … on tile …") is unambiguous among the blocks on stage.

When the module's lessons are done:

- [ ] **Step 6: Run** `npm test && npx playwright test tests/e2e/nojs.spec.ts tests/e2e/visual.spec.ts tests/e2e/styles.spec.ts tests/e2e/a11y.spec.ts tests/e2e/drawer.spec.ts tests/e2e/search.spec.ts`
      Expected: PASS with no baseline diff. A test that presses → or Next on a lesson that now asks (the a11y and
      drawer specs use `update-writes-new-row`) must still pass; if one fails, move the question, do not edit the
      test.
- [ ] **Step 7: Commit**

```bash
npm run format
git add src/courses/postgres/
git commit -m "Ask questions in the <module title> lessons

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 20: Document and verify

**Files:**

- Modify: `CLAUDE.md`
- Modify: `docs/superpowers/specs/2026-12-16-lesson-questions-design.md` (only if the build changed a decision)

- [ ] **Step 1: Update CLAUDE.md**

- Layout: add `lib/iso/question.ts` (question helpers and checks), `lib/quiz.ts` (answers in localStorage, keyed
  "<course>/<slug>" → step → right), `components/lesson/StaticQuestion.astro`, `tests/e2e/questions.spec.ts`.
- "How the stage works": a step's `ask` (choose / pick) is asked before the step plays while the previous step is
  on stage; `IsoStage.setPickable()`; blocks are named "Block <label> on tile <n>", never by kind.
- Pages → Lesson: the question panel, "Show me", Next while asking skips, Prev / step bar / links / Esc leave
  without answering, the feedback line, the finish panel's score and Try again; Course (live): the "3/4" score
  beside a lesson; Reset progress clears answers too.
- Design rules: localStorage keys gain `system-guru:quiz:v1`.
- Writing lessons: about 2 questions per lesson, the rules from Tasks 11–19 Step 2, and that `npm test` checks
  them (`questionProblems`).
- Visual regression tests: the `question-choose` and `question-pick` player screenshots.

- [ ] **Step 2: Run everything**

Run: `npm run verify`
Expected: PASS: `astro check` 0 errors, Prettier clean, every unit test, every end-to-end test on four projects.

- [ ] **Step 3: Check in the browser**

With the dev server, on `/postgres/update-writes-new-row/` and two more lessons (one pick question on a multi-floor
lesson such as `toast`), at 1440 and 375 wide, dark and light: ask, answer right, answer wrong, Show me, pick by
mouse and by keyboard, the finish panel's score, the course page's score, Reset progress. Take a screenshot of an
open question at each width.

- [ ] **Step 4: Commit**

```bash
npm run format
git add CLAUDE.md docs/superpowers/specs/2026-12-16-lesson-questions-design.md
git commit -m "Document lesson questions in CLAUDE.md

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
