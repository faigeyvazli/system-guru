# What-if switches Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A lesson can carry a switch between two values of one setting; flipping it keeps the reader on the same
step and morphs the stage, text, code and table into the other value's version. Six PostgreSQL lessons get one.

**Architecture:** `Scene.whatIf` lists only the replaced steps (whole `Step`s keyed by 1-based step number). Pure
helpers in `src/lib/iso/whatif.ts` build the other step list and check the data. The player swaps `scene.steps`
(the same object `IsoStage` reads) and redraws the current step with `IsoStage.go()`, which diffs blocks by id. The
switch is server-rendered by a new `WhatIfSwitch.astro`; lessons without `whatIf` render exactly as before.

**Tech Stack:** Astro 7 (static), TypeScript strict, plain browser TS, Vitest (unit), Playwright + axe (e2e).

**Spec:** `docs/superpowers/specs/2026-12-17-what-if-switches-design.md`. **Branch:** `what-if` (already created;
the spec is committed there). Never commit to `main`.

**House rules that apply to every task** (from `CLAUDE.md`): colours only through tokens (`light-dark()` pairs live in
`src/styles/tokens.css`); spacing with `--space-1 … --space-11` (no raw px for padding, margin or gap; small
position offsets such as a notch's `top` are fine); controls at least 44px both ways, with hover and press states;
mono for labels and kickers; never re-record a screenshot baseline to hide an unintended diff; run `npx prettier
--write` on files you touch. Commit messages end with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

---

## File map

| File                                                  | Change                                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| `src/lib/iso/types.ts`                                | `WhatIf` interface, `Scene.whatIf?`                                       |
| `src/lib/iso/question.ts`                             | export `HYPE`, `withoutCode`, `wordCount` (reused by whatif.ts)           |
| `src/lib/iso/whatif.ts` (new)                         | `stepsFor`, `changedSteps`, `changedWords`, `whatIfProblems`              |
| `src/lib/iso/stage.ts`                                | `sceneViewBox` also measures replacement steps                            |
| `tests/unit/whatif.test.ts` (new)                     | unit tests for the helpers and `sceneViewBox`                             |
| `tests/unit/lessons.test.ts`                          | switch rules, replacement steps through the step checks, frame rule       |
| `tests/unit/tile-numbers.test.ts`, `arrows.test.ts`   | also check each lesson's other-value step list                            |
| `tests/unit/palette.test.ts`                          | ΔE pairs count kinds from replacement steps                               |
| `src/courses/postgres/vacuum-cleans-up.ts`            | first switch: index on `balance`, no / yes                                |
| `src/components/lesson/WhatIfSwitch.astro` (new)      | the switch row and the "Changes steps …" line                             |
| `src/components/lesson/LessonPlayer.astro`            | renders the switch, the kicker, step bar notches, the no-JS note          |
| `src/lib/iso/player.ts`                               | `flip()`, rows diffed against what is shown, no questions on value 1      |
| `tests/e2e/whatif.spec.ts` (new), `nojs.spec.ts`, `visual.spec.ts` | behaviour, no-JS, the `whatif` screenshot                    |
| `src/courses/postgres/{uuid-page-splits,work-mem,isolation-levels,ctes,lock-queue}.ts` | one switch each      |
| `CLAUDE.md`                                           | documents the feature                                                     |

---

### Task 1: Types and the pure helpers

**Files:**

- Modify: `src/lib/iso/types.ts` (next to `interface Scene`, line ~126)
- Modify: `src/lib/iso/question.ts:60-68`
- Create: `src/lib/iso/whatif.ts`
- Modify: `src/lib/iso/stage.ts:254` (`sceneViewBox`)
- Test: `tests/unit/whatif.test.ts`

- [ ] **Step 1: Add the type.** In `src/lib/iso/types.ts`, above `export interface Scene`, add:

```ts
/**
 * A switch between two values of one setting. The lesson's own steps are the first value; `steps` lists, by 1-based
 * step number, the whole steps that differ under the second. Each keeps the block ids of the step it replaces where
 * the block is the same physical thing, so the stage morphs. Helpers and rules: src/lib/iso/whatif.ts.
 */
export interface WhatIf {
  /** The setting's name, shown in mono: 'fillfactor', 'work_mem'. */
  label: string;
  /** [the lesson's own value, the other value], shown on the two buttons. */
  options: [string, string];
  /** Step number (1-based) → the whole step under the other value. Never has an `ask`. */
  steps: Record<number, Step>;
}
```

and inside `interface Scene`, after `inspector?`:

```ts
  /** An optional what-if switch (see WhatIf). */
  whatIf?: WhatIf;
```

- [ ] **Step 2: Export the text helpers.** In `src/lib/iso/question.ts` change these three declarations from
      `const` to `export const` (bodies unchanged): `HYPE`, `withoutCode`, `wordCount`.

- [ ] **Step 3: Write the failing test.** Create `tests/unit/whatif.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { sceneViewBox } from '@/lib/iso/stage';
import { changedSteps, changedWords, stepsFor, whatIfProblems } from '@/lib/iso/whatif';
import type { Scene, Step, WhatIf } from '@/lib/iso/types';

const words = (n: number, tail = '') => `<p>${Array.from({ length: n }, () => 'word').join(' ')}${tail}.</p>`;
const step = (title: string, x = 0.14, extra: Partial<Step> = {}): Step => ({
  title,
  body: words(70),
  blocks: [{ id: 'a', x, y: 0.14, kind: 'live' }],
  ...extra,
});
const base = (): Scene => ({ cols: 8, rows: 1, steps: [step('one'), step('two'), step('three'), step('four')] });
const withSwitch = (steps: Record<number, Step>, extra: Partial<WhatIf> = {}): Scene => ({
  ...base(),
  whatIf: { label: 'fillfactor', options: ['90', '100'], steps, ...extra },
});

describe('stepsFor', () => {
  it('gives the own steps for 0 and replaces the listed steps for 1', () => {
    const s = withSwitch({ 2: step('two, full', 3.14), 4: step('four, full') });
    expect(stepsFor(s, 0)).toBe(s.steps);
    const other = stepsFor(s, 1);
    expect(other.map((x) => x.title)).toEqual(['one', 'two, full', 'three', 'four, full']);
    // Shared steps are the same objects, so the player can tell a shared step from a replaced one.
    expect(other[0]).toBe(s.steps[0]);
    expect(s.steps[1].title).toBe('two');
  });

  it('gives the own steps when the lesson has no switch', () => {
    const s = base();
    expect(stepsFor(s, 1)).toBe(s.steps);
  });
});

describe('changedSteps and changedWords', () => {
  it('lists the replaced step numbers in order and says them as a sentence', () => {
    const s = withSwitch({ 4: step('x'), 2: step('y'), 3: step('z') });
    expect(changedSteps(s)).toEqual([2, 3, 4]);
    expect(changedWords(s)).toBe('steps 2, 3 and 4');
    expect(changedWords(withSwitch({ 1: step('z'), 3: step('w') }))).toBe('steps 1 and 3');
    expect(changedWords(withSwitch({ 3: step('z') }))).toBe('step 3');
    expect(changedSteps(base())).toEqual([]);
  });
});

describe('whatIfProblems', () => {
  it('accepts a well-formed switch and a lesson without one', () => {
    expect(whatIfProblems(base())).toEqual([]);
    expect(whatIfProblems(withSwitch({ 2: step('two, full', 3.14), 4: step('four, full') }))).toEqual([]);
  });

  const two = () => ({ 2: step('a'), 3: step('b') });
  const ask = { kind: 'choose' as const, prompt: 'p', options: ['a', 'b'], answer: 0, explain: 'e.' };
  it.each([
    ['an empty label', withSwitch(two(), { label: ' ' }), 'label'],
    ['equal values', withSwitch(two(), { options: ['90', '90'] }), 'two different values'],
    ['an empty value', withSwitch(two(), { options: ['90', ''] }), 'two different values'],
    ['one replaced step', withSwitch({ 2: step('a') }), 'at least two'],
    ['a step number past the end', withSwitch({ 2: step('a'), 5: step('b') }), 'no step 5'],
    ['step 0', withSwitch({ 0: step('a'), 2: step('b') }), 'no step 0'],
    ['a copy of the step it replaces', withSwitch({ 2: step('two'), 3: step('b') }), 'same as'],
    ['a question', withSwitch({ 2: step('a', 0.14, { ask }), 3: step('b') }), 'question'],
    ['too few words', withSwitch({ 2: step('a', 0.14, { body: words(20) }), 3: step('b') }), '60 to 110'],
    ['too many words', withSwitch({ 2: step('a', 0.14, { body: words(120) }), 3: step('b') }), '60 to 110'],
    ['a hype word', withSwitch({ 2: step('a', 0.14, { body: words(70, ' a powerful idea') }), 3: step('b') }), 'hype'],
    ['an exclamation mark', withSwitch({ 2: step('a', 0.14, { body: words(70, '!') }), 3: step('b') }), 'exclamation'],
  ])('reports %s', (_what, scene, fragment) => {
    expect(whatIfProblems(scene).join('\n')).toContain(fragment);
  });
});

describe('sceneViewBox', () => {
  it('makes room for blocks that only the other value draws', () => {
    const s = withSwitch({ 2: step('two, far', 12.14), 3: step('three, far', 12.14) });
    expect(sceneViewBox(s)).not.toBe(sceneViewBox(base()));
  });
});
```

- [ ] **Step 4: Run it to see it fail.** Run: `npx vitest run tests/unit/whatif.test.ts`
      Expected: FAIL, `Failed to resolve import "@/lib/iso/whatif"`.

- [ ] **Step 5: Write the helpers.** Create `src/lib/iso/whatif.ts`:

```ts
import { andList } from '../words';
import { HYPE, withoutCode, wordCount } from './question';
import type { Scene, Step } from './types';

/**
 * What-if switches (WhatIf in ./types). Pure: used at build time (the switch markup, the checker) and by the player.
 */

/** The step list for the lesson's own value (0) or the other value (1). Shared steps are the same objects. */
export function stepsFor(scene: Scene, which: 0 | 1): Step[] {
  const w = scene.whatIf;
  if (which === 0 || !w) return scene.steps;
  return scene.steps.map((s, i) => w.steps[i + 1] ?? s);
}

/** The replaced step numbers (1-based), ascending. Empty without a switch. */
export const changedSteps = (scene: Scene): number[] =>
  Object.keys(scene.whatIf?.steps ?? {})
    .map(Number)
    .sort((a, b) => a - b);

/** "step 3", "steps 3 and 5", "steps 2, 3 and 5". */
export function changedWords(scene: Scene) {
  const n = changedSteps(scene);
  return `${n.length === 1 ? 'step' : 'steps'} ${andList(n.map(String))}`;
}

/** Everything wrong with a scene's what-if switch, as sentences. Empty when it is fine or absent. */
export function whatIfProblems(scene: Scene): string[] {
  const w = scene.whatIf;
  if (!w) return [];
  const out: string[] = [];
  if (!w.label.trim()) out.push('the switch needs a label');
  const [a = '', b = ''] = w.options;
  if (w.options.length !== 2 || !a.trim() || !b.trim() || a.trim() === b.trim())
    out.push('the switch needs two different values');
  const numbers = Object.keys(w.steps).map(Number);
  if (numbers.length < 2) out.push('the switch must replace at least two steps');
  for (const n of numbers) {
    const at = `what-if step ${n}`;
    if (!Number.isInteger(n) || n < 1 || n > scene.steps.length) {
      out.push(`${at}: the lesson has no step ${n}`);
      continue;
    }
    const s = w.steps[n];
    if (JSON.stringify(s) === JSON.stringify(scene.steps[n - 1])) out.push(`${at}: the same as the step it replaces`);
    if (s.ask) out.push(`${at}: a replacement step asks no question`);
    const count = wordCount(s.body);
    if (count < 60 || count > 110) out.push(`${at}: the text has ${count} words, not 60 to 110`);
    for (const t of [s.title, s.body]) {
      if (withoutCode(t).includes('!')) out.push(`${at}: no exclamation marks: ${t}`);
      if (HYPE.test(withoutCode(t))) out.push(`${at}: hype word: ${t}`);
    }
  }
  return out;
}
```

- [ ] **Step 6: Make `sceneViewBox` measure replacement steps.** In `src/lib/iso/stage.ts`, inside `sceneViewBox`,
      replace

```ts
  for (const step of scene.steps)
```

with

```ts
  // Both values of a what-if switch share one frame, so a flip never reframes the stage.
  for (const step of [...scene.steps, ...Object.values(scene.whatIf?.steps ?? {})])
```

- [ ] **Step 7: Run the tests.** Run: `npx vitest run tests/unit/whatif.test.ts tests/unit/question.test.ts`
      Expected: PASS. Then `npm run check` — expected: 0 errors.

- [ ] **Step 8: Commit.**

```bash
git add src/lib/iso/types.ts src/lib/iso/question.ts src/lib/iso/whatif.ts src/lib/iso/stage.ts tests/unit/whatif.test.ts
git commit -m "What-if switches: the WhatIf type, step helpers, rules, and one frame for both values

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Run every lesson check on replacement steps

**Files:**

- Modify: `tests/unit/lessons.test.ts`
- Modify: `tests/unit/tile-numbers.test.ts:74-79`, `tests/unit/arrows.test.ts:59-64`
- Modify: `tests/unit/palette.test.ts:105-108`

- [ ] **Step 1: lessons.test.ts.** Add imports:

```ts
import { sceneViewBox } from '@/lib/iso/stage';
import { whatIfProblems } from '@/lib/iso/whatif';
```

(merge `sceneViewBox` into the existing `@/lib/iso/stage` import). Inside the per-lesson `describe.each` callback,
after `it('asks only well-formed questions', …)`, add:

```ts
    it('switches only between well-formed versions', () => {
      expect(whatIfProblems(lesson.scene)).toEqual([]);
    });

    // The stage frame is measured over both values; replacement blocks must fit the lesson's own frame, so adding a
    // switch never moves a lesson's stage.
    it('keeps what-if blocks inside its own frame', () => {
      expect(sceneViewBox(lesson.scene)).toBe(sceneViewBox({ ...lesson.scene, whatIf: undefined }));
    });
```

Then replace the line

```ts
    it.each(steps.map((s, i) => [i + 1, s] as const))('step %i is consistent', (_n, step) => {
```

with

```ts
    const replaced = Object.entries(lesson.scene.whatIf?.steps ?? {}).map(
      ([n, s]) => [`what-if step ${n}`, s] as const,
    );
    it.each([...steps.map((s, i) => [`step ${i + 1}`, s] as const), ...replaced])('%s is consistent', (_n, step) => {
```

(the body of that test stays as it is).

- [ ] **Step 2: tile-numbers and arrows.** In both `tests/unit/tile-numbers.test.ts` and `tests/unit/arrows.test.ts`
      add `import { stepsFor } from '@/lib/iso/whatif';` and, in the `scenes` array, right after the
      `...lessons.map(…)` line:

```ts
  ...lessons
    .filter((l) => l.scene.whatIf)
    .map((l) => [`${l.slug} (what if)`, { ...l.scene, steps: stepsFor(l.scene, 1) }] as [string, Scene]),
```

- [ ] **Step 3: palette.** In `tests/unit/palette.test.ts`, in the loop over lessons, replace

```ts
    const kinds = [...new Set(l.scene.steps.flatMap((s) => s.blocks.map((b) => b.kind)))]
```

with

```ts
    const steps = [...l.scene.steps, ...Object.values(l.scene.whatIf?.steps ?? {})];
    const kinds = [...new Set(steps.flatMap((s) => s.blocks.map((b) => b.kind)))]
```

- [ ] **Step 4: Run.** Run: `npm test` — expected: PASS (no lesson has a switch yet, so only test names changed:
      "step 3 is consistent" keeps reading the same). `npm run check` — 0 errors.

- [ ] **Step 5: Commit.**

```bash
git add tests/unit/lessons.test.ts tests/unit/tile-numbers.test.ts tests/unit/arrows.test.ts tests/unit/palette.test.ts
git commit -m "Check what-if replacement steps like every other step, and keep them in the lesson's frame

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The first switch — `vacuum-cleans-up`, index on balance

The lesson's own story: no index on `balance`, so the three updates are HOT, and VACUUM leaves pointer 1 as a
redirect. With an index on `balance`, no update can be HOT (each changes an indexed column; PostgreSQL 16+ only
exempts BRIN-style summarizing indexes, and this is a B-tree). VACUUM then removes the dead versions, deletes their
index entries, and marks pointers 1, 4 and 5 unused; the next insert takes the lowest free pointer, `(0,1)`
(`PageAddItemExtended` scans for the first unused line pointer). Checked against PostgreSQL 13 to 18, the lesson's
range: README.HOT, `vacuumlazy.c` (index vacuuming is only bypassed when under 2% of pages have dead items; this table
has one page), `bufpage.c`, the pageinspect docs (`lp_flags` 0 unused, 1 normal, 2 redirect, 3 dead).

Replaced steps: 2, 4, 5, 6. Steps 1 and 3 are shared.

**Files:**

- Modify: `src/courses/postgres/vacuum-cleans-up.ts`

- [ ] **Step 1: Share the autovacuum step's words.** Above `export const lesson`, add:

```ts
const unused = (ctid: string) => row(cols(ctid, '', '', ''), 'unused');

/** Step 6 says the same under both values; only the page differs. */
const autovacuum = {
  title: 'Autovacuum runs this for you',
  body: `<p>You rarely type VACUUM. Background workers called <em>autovacuum</em> vacuum a table once its dead versions pass a threshold: 50 rows plus 20% of the table, by default (PostgreSQL 18 also caps it at 100 million).</p>
<p>On a 100-million-row table that is 20 million dead rows before anyone cleans up. Big, busy tables usually get a lower setting of their own, so cleanup runs earlier and in smaller pieces.</p>`,
  code: `SELECT relname, n_dead_tup, last_autovacuum
FROM pg_stat_user_tables ORDER BY n_dead_tup DESC LIMIT 5;

ALTER TABLE accounts SET (autovacuum_vacuum_scale_factor = 0.01);`,
};
```

and change the last step in `steps` from its literal `title`, `body` and `code` to `...autovacuum,` followed by the
same `blocks`, `links` and `rows` it has now. (The text is byte-for-byte the current text; nothing visible changes.)

- [ ] **Step 2: Add the switch.** In `scene`, after `inspector: { … },` and before `steps:`, add:

```ts
    whatIf: {
      label: 'index on balance',
      options: ['no', 'yes'],
      steps: {
        2: {
          title: 'An index on balance rules out HOT',
          body: `<p>Now give <code>balance</code> an index. Each update changed an indexed column, so none of them could be a <em>HOT update</em> (heap-only tuple). The page still had room, so the new versions landed on page 0 as before.</p>
<p>The difference is in the indexes. Every version gets its own entry in each index, so the three updates added six entries. The primary-key index now holds four entries for id 1, one per version, and a lookup must check them against the heap to find the live one.</p>`,
          code: `CREATE INDEX ON accounts (balance);  -- before the three updates

SELECT n_tup_upd, n_tup_hot_upd
FROM pg_stat_user_tables WHERE relname = 'accounts';
--  n_tup_upd | n_tup_hot_upd
--          3 |             0`,
          blocks: [
            tup('t1', 1, 'dead', '100'),
            t2,
            t3,
            tup('t4', 4, 'dead', '180', { focus: true }),
            tup('t5', 5, 'dead', '190', { focus: true }),
            t6(true),
          ],
          links: chain,
          rows: deadRows,
        },
        4: {
          title: 'VACUUM frees every dead pointer',
          body: `<p>Session D finishes, and VACUUM runs again. It removes the three dead versions, then deletes the index entries that point to them, and only then frees pointers 1, 4 and 5.</p>
<p>No redirect is needed this time. The live version at <code>(0,6)</code> has index entries of its own, so no entry names <code>(0,1)</code> any more. The work moved to the indexes: VACUUM reads each index through to find the entries to delete.</p>`,
          code: `-- session D
COMMIT;

VACUUM accounts;
-- lp_flags: 0 unused, 1 normal, 2 redirect, 3 dead
SELECT lp, lp_flags
FROM heap_page_items(get_raw_page('accounts', 0));
--  lp 1, 4, 5 → 0;  lp 2, 3, 6 → 1`,
          blocks: [t2, t3, t6(true)],
          rows: [unused('(0,1)'), r2, r3, unused('(0,4)'), unused('(0,5)'), r6],
        },
        5: {
          title: 'The insert takes pointer 1',
          body: `<p>VACUUM rarely shrinks the file: it can only cut off completely empty pages at the very end. It records the freed bytes in the free space map instead, and the next insert reuses them.</p>
<p>This time pointer 1 is free as well, and PostgreSQL takes the lowest free pointer on the page, so the new row lands at <code>(0,1)</code>. Like every insert, it also adds an entry to each index: one in the primary key, one in the balance index.</p>`,
          code: `INSERT INTO accounts VALUES (4, 500);  -- xid 744
SELECT ctid FROM accounts WHERE id = 4;  -- (0,1)`,
          blocks: [tup('t1b', 1, 'live', '500', { focus: true }), t2, t3, t6()],
          rows: [
            row(cols('(0,1)', '744', '0', 'id=4 balance=500'), 'live'),
            r2,
            r3,
            unused('(0,4)'),
            unused('(0,5)'),
            r6,
          ],
        },
        6: {
          ...autovacuum,
          blocks: [
            tup('t1b', 1, 'live', '500'),
            t2,
            t3,
            t6(),
            pillar('auto', 3.4, -1.7, 'autovacuum', { focus: true }),
          ],
          rows: [
            row(cols('(0,1)', '744', '0', 'id=4 balance=500'), 'live'),
            r2,
            r3,
            unused('(0,4)'),
            unused('(0,5)'),
            r6,
          ],
        },
      },
    },
```

- [ ] **Step 3: Add the source.** In `further`, after the README.HOT entry, add:

```ts
    { label: 'pageinspect (heap_page_items)', href: 'https://www.postgresql.org/docs/current/pageinspect.html' },
```

- [ ] **Step 4: Run.** Run: `npm test` — expected: PASS, including `postgres/vacuum-cleans-up › switches only between
      well-formed versions`, `keeps what-if blocks inside its own frame`, `what-if step 2 is consistent` … `6`,
      `vacuum-cleans-up (what if)` in tile-numbers and arrows. If the frame test fails, a replacement block sits
      outside the lesson's own frame: move it, never relax the test.

- [ ] **Step 5: Commit.**

```bash
git add src/courses/postgres/vacuum-cleans-up.ts
git commit -m "vacuum-cleans-up: what if balance has an index (no HOT, no redirect, pointer 1 reused)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The switch markup, the kicker, notches and the no-JS note

**Files:**

- Create: `src/components/lesson/WhatIfSwitch.astro`
- Modify: `src/components/lesson/LessonPlayer.astro`

- [ ] **Step 1: Create the component.** `src/components/lesson/WhatIfSwitch.astro`:

```astro
---
import { changedWords } from '@/lib/iso/whatif';
import type { Scene, WhatIf } from '@/lib/iso/types';

/**
 * The what-if switch above the stage (WhatIf in lib/iso/types.ts): two aria-pressed buttons, the lesson's own value
 * first and pressed. player.ts flips it ([data-whatif-option]). Hidden without JavaScript (LessonPlayer's noscript).
 */
interface Props {
  scene: Scene & { whatIf: WhatIf };
}
const { scene } = Astro.props;
const w = scene.whatIf;
---

<div class="whatif" data-whatif>
  <div class="whatif__switch" role="group" aria-label={`What if: ${w.label}`}>
    <span class="whatif__what" aria-hidden="true">What if</span>
    <code class="whatif__label" aria-hidden="true">{w.label}</code>
    <span class="whatif__options">
      {
        w.options.map((o, i) => (
          <button type="button" class="whatif__btn" data-whatif-option={i} aria-pressed={i === 0 ? 'true' : 'false'}>
            {o}
          </button>
        ))
      }
    </span>
  </div>
  <p class="whatif__note">Changes {changedWords(scene)}</p>
</div>

<style>
  .whatif {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }
  .whatif__switch {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .whatif__what {
    font: 500 var(--step--1) / 1.4 var(--font-mono);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .whatif__label {
    font: 500 var(--step--1) / 1.4 var(--font-mono);
    color: var(--text);
  }
  .whatif__options {
    display: inline-flex;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-1);
  }
  .whatif__btn {
    min-width: 44px;
    min-height: 44px;
    padding: 0 var(--space-3);
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--text-2);
    font: 500 var(--step--1) / 1 var(--font-mono);
    cursor: pointer;
    transition:
      background-color var(--t-med) var(--ease-out),
      color var(--t-med) var(--ease-out);
  }
  .whatif__btn:first-child {
    border-radius: var(--r-1) 0 0 var(--r-1);
  }
  .whatif__btn:last-child {
    border-radius: 0 var(--r-1) var(--r-1) 0;
  }
  .whatif__btn + .whatif__btn {
    border-left: 1px solid var(--line-strong);
  }
  .whatif__btn:hover {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--text);
  }
  .whatif__btn:active {
    background: color-mix(in srgb, var(--accent) 22%, transparent);
  }
  .whatif__btn[aria-pressed='true'] {
    background: var(--accent);
    color: var(--accent-ink);
  }
  .whatif__btn[aria-pressed='true']:hover {
    background: var(--accent-hover);
  }
  .whatif__note {
    font-size: var(--step--1);
    color: var(--text-muted);
  }
  /* Below 1024px the stage column is display: contents and its children are ordered; stay above the stage. */
  @media (max-width: 1023px) {
    .whatif {
      order: 1;
    }
  }
</style>
```

- [ ] **Step 2: Wire it into the player.** In `src/components/lesson/LessonPlayer.astro`:

  1. Imports: add `import WhatIfSwitch from '@/components/lesson/WhatIfSwitch.astro';` and
     `import { changedSteps, changedWords } from '@/lib/iso/whatif';`. In the frontmatter, after `const legend = …`,
     add:

     ```ts
     const whatIf = scene.whatIf;
     const changed = new Set(changedSteps(scene));
     ```

  2. Step bar: in the segment's `class:list`, add the notch class:

     ```astro
     class:list={['stepbar__seg', { 'is-current': i === 0, 'stepbar__seg--whatif': changed.has(i + 1) }]}
     ```

  3. First thing inside `<div class="player__visual">`, before `<div class="stage-card">`:

     ```astro
     {whatIf && <WhatIfSwitch scene={{ ...scene, whatIf }} />}
     ```

  4. In the narrative, between the `data-step-index` paragraph and the `data-step-title` heading:

     ```astro
     {
       whatIf && (
         <p class="whatif-kicker" data-whatif-kicker hidden>
           What if {whatIf.label} = {whatIf.options[1]}
         </p>
       )
     }
     ```

  5. In the `<noscript class="static-steps">` style block, add `.player .whatif,` to the selector list. After the
     closing `</ol>` of `data-static-steps`, still inside the noscript:

     ```astro
     {
       whatIf && (
         <p class="static-steps__whatif">
           With {whatIf.label} = {whatIf.options[1]}, {changedWords(scene)} differ. Turn on JavaScript to see them.
         </p>
       )
     }
     ```

  6. Styles (in the component's `<style>`, near `.stepbar__seg.is-current::before` and `.step-index`):

     ```css
     /* A step the what-if switch replaces: a small diamond above its segment. */
     .stepbar__seg--whatif::after {
       content: '';
       position: absolute;
       top: 8px;
       left: 50%;
       width: 6px;
       height: 6px;
       translate: -50% 0;
       rotate: 45deg;
       border-radius: 1px;
       background: var(--warn);
     }
     .whatif-kicker {
       font: 500 var(--step--1) / 1.4 var(--font-mono);
       color: var(--warn);
       letter-spacing: 0.04em;
     }
     .static-steps__whatif {
       color: var(--text-2);
     }
     ```

- [ ] **Step 3: Build and look.** Run `npm run check` (0 errors) and `npm run build`. Then confirm the markup:

```bash
grep -c 'data-whatif' dist/postgres/vacuum-cleans-up/index.html
grep -c 'data-whatif' dist/postgres/update-writes-new-row/index.html
grep -o 'stepbar__seg--whatif' dist/postgres/vacuum-cleans-up/index.html | wc -l
```

Expected: a positive count, `0`, and `4`.

- [ ] **Step 4: Commit.**

```bash
git add src/components/lesson/WhatIfSwitch.astro src/components/lesson/LessonPlayer.astro
git commit -m "What-if switch markup: the switch row, the kicker, step bar notches, the no-JS note

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The player flips, with end-to-end tests

**Files:**

- Modify: `src/lib/iso/player.ts`
- Create: `tests/e2e/whatif.spec.ts`
- Modify: `tests/e2e/nojs.spec.ts`

- [ ] **Step 1: Write the failing e2e test.** Create `tests/e2e/whatif.spec.ts`:

```ts
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * What-if switches (WhatIf in src/lib/iso/types.ts). vacuum-cleans-up switches "index on balance" between no (its own
 * steps) and yes, which replaces steps 2, 4, 5 and 6. On its own value it asks before steps 3 and 4.
 */
const lesson = '/postgres/vacuum-cleans-up/';

const index = (page: Page) => page.locator('[data-step-index]').first();
const title = (page: Page) => page.locator('[data-step-title]');
const kicker = (page: Page) => page.locator('[data-whatif-kicker]');
const panel = (page: Page) => page.locator('.question');
const next = (page: Page) => page.getByRole('button', { name: /Next step/ });
const group = (page: Page) => page.getByRole('group', { name: 'What if: index on balance' });
const own = (page: Page) => group(page).getByRole('button', { name: 'no', exact: true });
const other = (page: Page) => group(page).getByRole('button', { name: 'yes', exact: true });
const block = (page: Page, id: string) => page.locator(`svg[data-stage] .iso-blocks [data-id="${id}"]`);

const open = async (page: Page, step: number) => {
  await page.goto(`${lesson}#step-${step}`);
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await expect(index(page)).toHaveText(`Step ${step} of 6`);
};

test("starts on the lesson's own value and names the steps it changes", async ({ page }) => {
  await open(page, 1);
  await expect(own(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(other(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.whatif__note')).toHaveText('Changes steps 2, 4, 5 and 6');
  await expect(kicker(page)).toBeHidden();
  const marked = await page
    .locator('.stepbar__seg--whatif')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-goto')) + 1));
  expect(marked).toEqual([2, 4, 5, 6]);
});

test('a flip keeps the step and swaps stage, text and code; flipping back restores them', async ({ page }) => {
  await open(page, 4);
  await expect(title(page)).toHaveText('VACUUM removes what no one can see');
  await expect(block(page, 't1')).toHaveCount(1);

  await other(page).click();
  await expect(index(page)).toHaveText('Step 4 of 6');
  await expect(title(page)).toHaveText('VACUUM frees every dead pointer');
  await expect(kicker(page)).toBeVisible();
  await expect(kicker(page)).toHaveText('What if index on balance = yes');
  await expect(block(page, 't1')).toHaveCount(0);
  await expect(page.locator('[data-step-sql]')).toContainText('heap_page_items');
  await expect(page.locator('.stepbar__seg[data-goto="3"]')).toHaveAttribute(
    'aria-label',
    'Step 4: VACUUM frees every dead pointer',
  );
  await expect(other(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(other(page)).toBeFocused();

  await own(page).click();
  await expect(title(page)).toHaveText('VACUUM removes what no one can see');
  await expect(block(page, 't1')).toHaveCount(1);
  await expect(kicker(page)).toBeHidden();
});

test('a shared step stays as it is, with the kicker on', async ({ page }) => {
  await open(page, 3);
  await other(page).click();
  await expect(title(page)).toHaveText('An open transaction blocks cleanup');
  await expect(kicker(page)).toBeVisible();
});

test('on the other value, Next plays a step with a question without asking', async ({ page }) => {
  await open(page, 2);
  await other(page).click();
  await next(page).click();
  await expect(index(page)).toHaveText('Step 3 of 6');
  await expect(panel(page)).toHaveCount(0);
});

test('a question open at the flip closes, and focus stays on the switch', async ({ page }) => {
  await open(page, 2);
  await next(page).click();
  await expect(panel(page)).toBeVisible();
  await other(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(index(page)).toHaveText('Step 2 of 6');
  await expect(title(page)).toHaveText('An index on balance rules out HOT');
  await expect(other(page)).toBeFocused();
});

test('the keyboard reaches and presses both buttons', async ({ page }) => {
  await open(page, 1);
  await own(page).focus();
  await page.keyboard.press('Tab');
  await expect(other(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(other(page)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(own(page)).toHaveAttribute('aria-pressed', 'true');
});

test('no serious axe violations with the switch flipped', async ({ page }) => {
  await open(page, 4);
  await other(page).click();
  await expect(title(page)).toHaveText('VACUUM frees every dead pointer');
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious).toEqual([]);
});

test('a lesson without a switch has none', async ({ page }) => {
  await page.goto('/postgres/update-writes-new-row/');
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await expect(page.locator('[data-whatif]')).toHaveCount(0);
  await expect(page.locator('[data-whatif-kicker]')).toHaveCount(0);
  await expect(page.locator('.stepbar__seg--whatif')).toHaveCount(0);
});
```

- [ ] **Step 2: Run it to see it fail.** Run: `npx playwright test tests/e2e/whatif.spec.ts --project=desktop`
      Expected: the first and last tests pass (markup exists); the flip tests FAIL (clicking does nothing yet).

- [ ] **Step 3: Implement the flip in `src/lib/iso/player.ts`.**

  1. Imports: add `import { stepsFor } from './whatif';`. Add to the hooks comment:
     ` *   data-whatif-option="0|1"  what-if switch buttons (aria-pressed); data-whatif-kicker  shown on value 1`.

  2. After `const slug = root.dataset.lesson;`:

     ```ts
     /** The lesson's own steps. scene.steps holds the version on stage: the what-if switch swaps it (IsoStage reads the same object). */
     const own = scene.steps;
     let which: 0 | 1 = 0;
     ```

  3. In `ui`, add:

     ```ts
         whatif: [...root.querySelectorAll<HTMLButtonElement>('[data-whatif-option]')],
         whatifKicker: $<HTMLElement>('[data-whatif-kicker]'),
     ```

  4. Replace `renderRows` so it compares with the rows on screen, not with `scene.steps[current]` (after a flip the
     current step's rows are the other version's):

     ```ts
     /** The rows on screen, to mark what changed. Null before the first render. */
     let shownRows: InspectorRow[] | null = null;

     function renderRows(i: number) {
       if (!ui.rows) return;
       const rows = scene.steps[i].rows ?? [];
       const before = new Map((shownRows ?? []).map((r) => [rowKey(r), JSON.stringify(r)]));
       ui.rows.replaceChildren(
         ...rows.map((r) => {
           const tr = document.createElement('tr');
           tr.dataset.state = r.state;
           if (shownRows && before.get(rowKey(r)) !== JSON.stringify(r)) tr.classList.add('is-changed');
           for (const v of r.cells) {
             const td = document.createElement('td');
             td.textContent = v;
             tr.append(td);
           }
           const td = document.createElement('td');
           const pill = document.createElement('span');
           pill.className = 'state-pill';
           pill.textContent = r.label ?? STATE_LABEL[r.state];
           td.append(pill);
           tr.append(td);
           return tr;
         }),
       );
       shownRows = rows;
     }
     ```

  5. `show`: change the signature to
     `function show(i: number, opts: { instant?: boolean; fromHash?: boolean; redraw?: boolean } = {})` and the early
     return to `if (i === current && !opts.redraw) return;`.

  6. `forward`: the lesson's own value asks; the other value never does:

     ```ts
         const q = slug && which === 0 && n < total ? scene.steps[n].ask : undefined;
     ```

  7. After `skip()`, add:

     ```ts
     /** Step names in the step bar and the step list follow the version on stage. */
     function nameSteps() {
       ui.gotos.forEach((b) => {
         const n = Number(b.dataset.goto);
         const title = scene.steps[n]?.title;
         if (!title) return;
         const tip = b.querySelector('.stepbar__tip');
         if (tip) {
           b.setAttribute('aria-label', `Step ${n + 1}: ${title}`);
           const num = tip.querySelector('.stepbar__n');
           tip.replaceChildren(...(num ? [num] : []), ` ${title}`);
         } else if (b.lastElementChild) b.lastElementChild.textContent = title;
       });
     }

     /**
      * Flip the what-if switch: swap the step list and redraw the current step in place, so the stage morphs. A step
      * both values share is left alone. An open question closes unanswered; focus stays on the switch.
      */
     function flip(to: 0 | 1) {
       if (to === which || !scene.whatIf) return;
       closeQuestion();
       which = to;
       const was = scene.steps[current];
       scene.steps = stepsFor({ ...scene, steps: own }, to);
       ui.whatif.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.whatifOption) === to)));
       if (ui.whatifKicker) ui.whatifKicker.hidden = to === 0;
       nameSteps();
       if (scene.steps[current] !== was) show(current, { redraw: true });
     }
     ```

  8. With the other listeners (after `ui.gotos.forEach(…)`):

     ```ts
     ui.whatif.forEach((b) => b.addEventListener('click', () => flip(Number(b.dataset.whatifOption) === 1 ? 1 : 0)));
     ```

- [ ] **Step 4: No-JS check.** In `tests/e2e/nojs.spec.ts` add `'[data-whatif]'` to `jsOnly` and
      `'/postgres/vacuum-cleans-up/'` to `pages`, and add:

```ts
test('without JavaScript a what-if lesson says which steps the other value changes', async ({ page }) => {
  await page.goto('/postgres/vacuum-cleans-up/');
  await expect(page.locator('.static-steps__whatif')).toHaveText(
    'With index on balance = yes, steps 2, 4, 5 and 6 differ. Turn on JavaScript to see them.',
  );
});
```

- [ ] **Step 5: Run.** Run: `npx playwright test tests/e2e/whatif.spec.ts tests/e2e/nojs.spec.ts tests/e2e/questions.spec.ts`
      (all four projects). Expected: PASS. Then `npm test` and `npm run check`: PASS, 0 errors.

- [ ] **Step 6: Commit.**

```bash
git add src/lib/iso/player.ts tests/e2e/whatif.spec.ts tests/e2e/nojs.spec.ts
git commit -m "Player: flip the what-if switch in place; no questions on the other value; e2e and no-JS tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The `whatif` screenshot, and no other baseline moves

**Files:**

- Modify: `tests/e2e/visual.spec.ts`
- Create: `tests/e2e/__screenshots__/<project>/whatif.png` (four projects)

- [ ] **Step 1: Add the screenshot test.** In `tests/e2e/visual.spec.ts`, after the question screenshots loop:

```ts
test('looks the same: whatif', async ({ page }) => {
  await page.goto('/postgres/vacuum-cleans-up/#step-4');
  await expect(page.locator('.player')).toHaveClass(/\bis-ready\b/);
  await page
    .getByRole('group', { name: 'What if: index on balance' })
    .getByRole('button', { name: 'yes', exact: true })
    .click();
  await expect(page.locator('[data-step-title]')).toHaveText('VACUUM frees every dead pointer');
  await page.mouse.move(0, 0);
  await settle(page);
  // Let the stage finish its morph before the picture.
  await page.waitForTimeout(1200);
  // The pinned controls (mobile) sit wherever the page scrolled to.
  await expect(page.locator('.player')).toHaveScreenshot('whatif.png', {
    mask: [page.locator('.player .controls')],
  });
});
```

- [ ] **Step 2: Record only it.** Run: `npx playwright test -g "same: whatif$" --update-snapshots`. Open the four
      new `whatif.png` files and check: the switch row above the stage with "yes" pressed, the kicker, the step text,
      three blocks on stage, the notched step bar segments (desktop).

- [ ] **Step 3: Everything else unchanged.** Run: `npm run test:e2e`. Expected: PASS with no other snapshot
      written or failing. If `stage.spec` (it reads `vacuum-cleans-up` step 4), `styles.spec` or any visual baseline
      fails, that is a bug in Tasks 1–5 (most likely a frame or markup change on lessons without a switch): fix it,
      do not re-record.

- [ ] **Step 4: Commit.**

```bash
git add tests/e2e/visual.spec.ts tests/e2e/__screenshots__/*/whatif.png
git commit -m "Add the whatif player screenshot

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Tasks 7–11: One switch per lesson

One task per lesson, in this order, each its own commit. They share the procedure below; only the lesson and its
setting differ.

| Task | Lesson file                                 | Setting (spec)                         | Versions to check |
| ---- | ------------------------------------------- | -------------------------------------- | ----------------- |
| 7    | `src/courses/postgres/uuid-page-splits.ts`  | random UUIDs vs time-ordered UUIDs     | the lesson's `versions` |
| 8    | `src/courses/postgres/work-mem.ts`          | a small vs a large `work_mem`          | the lesson's `versions` |
| 9    | `src/courses/postgres/isolation-levels.ts`  | READ COMMITTED vs REPEATABLE READ      | the lesson's `versions` |
| 10   | `src/courses/postgres/ctes.ts`              | folded in vs `MATERIALIZED`            | the lesson's `versions` |
| 11   | `src/courses/postgres/lock-queue.ts`        | no `lock_timeout` vs `lock_timeout` set | the lesson's `versions` |

**Procedure for each:**

- [ ] **Step 1: Read.** The whole lesson file, `src/courses/postgres/vacuum-cleans-up.ts` (the worked example: the
      `whatIf` block, shared constants, a step reused with `...`), and the "Writing lessons" section of `CLAUDE.md`.

- [ ] **Step 2: Decide the switch.** `label` is the setting as a reader would type it (`work_mem`, `lock_timeout`,
      `key`, `isolation`, `CTE`); `options[0]` is the lesson's own value as its steps already show it, `options[1]`
      the other (short: about 12 characters each, for example `'4MB'` / `'64MB'`, `'none'` / `'2s'`). List the
      steps whose title, text, code, stage or table would be untrue or different under the other value. Replace
      those, and at least two.
      **Stop condition:** where the lesson already walks through both values in turn (`uuid-page-splits`,
      `isolation-levels`), replace only steps where the other value shows something the lesson does not. If fewer
      than two such steps exist, do not write anything: report BLOCKED with a proposed different setting for this
      lesson and the steps it would replace. The controller asks the user.

- [ ] **Step 3: Check every claim.** Against the PostgreSQL docs for the lesson's `versions` range (version-specific
      pages, e.g. `https://www.postgresql.org/docs/13/…` for the oldest, `/docs/current/` for the newest) or the
      source. Numbers that depend on version or settings: say so or leave them out. Add any new source to `further`.

- [ ] **Step 4: Write the replacement steps** in `scene.whatIf`, after `inspector`. Rules: each is a complete `Step`
      (title, body, code, blocks, links, rows), no `ask`; 60–110 words in `<p>` paragraphs (`<code>`, `<em>` only);
      at most one new term, defined in the same sentence; plain words, active voice; one statement a reader can
      paste and run; keep the block ids of the step it replaces for the same physical thing so the stage morphs;
      every block inside the frame the lesson's own steps already use (the unit test checks); no new block kinds
      unless needed (the palette test then checks ΔE). Share text with the own step through a constant when a
      step's words are the same under both values.

- [ ] **Step 5: Run.** `npm test` (expected PASS, including `<slug> › switches only between well-formed versions`,
      `keeps what-if blocks inside its own frame`, every `what-if step N is consistent`, and `<slug> (what if)` in
      tile-numbers and arrows) and `npm run check` (0 errors). `npx prettier --write` the file.

- [ ] **Step 6: Look.** `npm run build`, then open the lesson in the dev server (`npm run dev`,
      `http://localhost:4321/postgres/<slug>/`), flip on each replaced step, and confirm the stage morphs (no block
      flying in from nowhere unless that is the point), the text reads right, and the table marks what changed.

- [ ] **Step 7: Commit.**

```bash
git add src/courses/postgres/<slug>.ts
git commit -m "<slug>: what if <setting> = <other value>

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Each of these tasks gets an accuracy review against the docs (as Part A's questions did), besides the usual spec and
quality reviews.

---

### Task 12: Documentation and the full check

**Files:**

- Modify: `CLAUDE.md`

- [ ] **Step 1: CLAUDE.md.** Add, in the existing style:
  - Layout: `lib/iso/whatif.ts  What-if switches: stepsFor, changedSteps, changedWords, whatIfProblems` under
    `lib/iso/question.ts`; `WhatIfSwitch` in the `components/lesson/` list; `whatif` in the e2e list
    (`whatif.spec.ts`) and the unit list (`whatif.test.ts`).
  - Pages → Lesson: a bullet **What-if switches** — the switch row above the stage (label, two `aria-pressed`
    buttons, "Changes steps …"), notches on replaced step bar segments, a flip stays on the step and redraws in
    place (`IsoStage.go`), the kicker "What if <label> = <value>", step names follow the version on stage,
    questions never asked on the other value (an open one closes), not saved, `#step-N` and progress unchanged,
    hidden without JavaScript with one printed line naming the other value's steps.
  - How the stage works: `Scene.whatIf` (`label`, `options`, `steps` keyed by 1-based number, whole steps, keep
    block ids, no `ask`), and that `sceneViewBox` measures both values.
  - Writing lessons: a **What-if switches** paragraph — the six lessons that have one; the rules `npm test`
    enforces (`whatIfProblems`: label, two different values, at least two replaced steps that exist and differ,
    no `ask`, 60–110 words, no "!" or hype words; every step check runs on replacement steps; replacement blocks
    stay inside the lesson's own frame); beyond the checker: replace every step the other value makes untrue,
    check claims for the whole version range.
  - Visual regression tests: `whatif` is a player screenshot of `vacuum-cleans-up` step 4 with the other value on.

- [ ] **Step 2: Full check.** Run: `npm run verify`. Expected: check clean, Prettier clean, every unit and e2e test
      passes.

- [ ] **Step 3: Browser check.** With the dev server, open `/postgres/vacuum-cleans-up/#step-4` at 1440 wide (dark)
      and 375 wide (light): the switch fits on one row at 1440 and wraps cleanly at 375, buttons are 44px, the
      kicker shows after a flip, the stage morphs, and nothing scrolls sideways.

- [ ] **Step 4: Commit.**

```bash
git add CLAUDE.md
git commit -m "Document the what-if switches in CLAUDE.md

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
