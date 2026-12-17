import { legendFor } from './labels';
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
 * Where a block stands, in the words the stage prints on its floor: "tile 3" on a single-row floor, "column +8" with
 * column labels, "column 2, row 3" on a multi-row floor (rows count back to front, as the right face prints them),
 * and " of <floor label>" when the scene has several floors. Undefined off every floor, or when nothing is printed.
 */
export function placeOf(scene: Scene, b: Pick<Block, 'x' | 'y'>): string | undefined {
  const floors = floorsOf(scene);
  for (const f of floors) {
    const col = Math.floor(b.x - f.x);
    const row = Math.floor(b.y - f.y);
    if (col < 0 || row < 0 || col >= f.cols || row >= f.rows) continue;
    const of = floors.length > 1 && f.label ? f.label : undefined;
    if (f.numbers === false) return of;
    const c = f.colLabels?.[col] ?? String(col + 1);
    const r = f.rowLabels?.[row] ?? String(row + 1);
    const at = f.rows > 1 ? `column ${c}, row ${r}` : f.colLabels ? `column ${c}` : `tile ${c}`;
    return of ? `${at} of ${of}` : at;
  }
  return undefined;
}

/** What a pickable block is called: its label (else its id) and its place. Never its kind, which is the answer. */
export function blockName(scene: Scene, b: Pick<Block, 'id' | 'x' | 'y' | 'label'>) {
  const place = placeOf(scene, b);
  return `Block ${b.label || b.id}${place ? ` on ${place}` : ''}`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const isRight = (q: Question, value: number | string) => value === q.answer;

/** The right answer as HTML: "B: <option>" or the block's name. `n` is the 0-based index of the step the question leads into. */
export function answerHtml(q: Question, scene: Scene, n: number): string {
  if (q.kind === 'choose') {
    const i = Number(q.answer);
    return `${LETTERS[i]}: ${q.options?.[i] ?? ''}`;
  }
  const b = scene.steps[n - 1]?.blocks.find((x) => x.id === q.answer);
  return escapeHtml(b ? blockName(scene, b) : String(q.answer));
}

/** The line shown above the step after an answer. `n` is the 0-based index of the step the question leads into. */
export const feedbackHtml = (q: Question, right: boolean, scene: Scene, n: number) =>
  right ? `Right. ${q.explain}` : `Not quite: the answer is ${answerHtml(q, scene, n)}. ${q.explain}`;

export const HYPE = /\b(powerful|seamless(ly)?|unlock(s|ed)?|dive into|under the hood)\b/i;
const NOT_CODE_TAG = /<(?!\/?code>)[^>]*>/;
export const withoutCode = (html: string) => html.replace(/<code>[\s\S]*?<\/code>/g, '');
export const wordCount = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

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
      if (opts.some((o) => !o.trim())) out.push(`${at}: an option is empty`);
      if (opts.some((o) => /\.\s*$/.test(o))) out.push(`${at}: an option ends with a full stop`);
      const a = q.answer;
      if (typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a >= opts.length)
        out.push(`${at}: the answer is not one of the options`);
    } else {
      if (q.options) out.push(`${at}: a pick question has no options`);
      const prev = scene.steps[i - 1]?.blocks ?? [];
      const before = prev.map((b) => b.id);
      const seen = new Set<string>();
      const repeated = new Set<string>();
      for (const blk of prev) {
        const name = blockName(scene, blk);
        if (seen.has(name)) repeated.add(name);
        seen.add(name);
      }
      for (const name of repeated) out.push(`${at}: blocks on the previous step's stage share a name: ${name}`);
      // A block labelled with the word for the answer's state (the legend word of its kind in step n, else n-1)
      // would give the answer away. Words for other kinds are fine: actors are often labelled with their own.
      const answerKind = (scene.steps[i].blocks.find((x) => x.id === q.answer) ?? prev.find((x) => x.id === q.answer))
        ?.kind;
      const word = legendFor(scene)
        .find((l) => l.kind === answerKind)
        ?.label.trim()
        .toLowerCase();
      if (word)
        for (const blk of prev)
          if (blk.label && blk.label.trim().toLowerCase() === word)
            out.push(`${at}: a block label names the answer's state: ${blk.label}`);
      if (typeof q.answer !== 'string' || !before.includes(q.answer))
        out.push(`${at}: the answer is not a block on the previous step's stage`);
    }
    if (!/\.\s*$/.test(q.explain)) out.push(`${at}: the explanation does not end with a full stop`);
  });
  return out;
}
