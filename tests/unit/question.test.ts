import { describe, expect, it } from 'vitest';
import {
  answerHtml,
  blockName,
  feedbackHtml,
  isRight,
  questionProblems,
  questionSteps,
  placeOf,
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
  it('says tile N on a single-row floor', () => {
    expect(placeOf(scene([]), { x: 0.14, y: 0.14 })).toBe('tile 1');
    expect(placeOf(scene([]), { x: 3.14, y: 0.14 })).toBe('tile 4');
  });

  it('gives no place off every floor', () => {
    expect(placeOf(scene([]), { x: 2.2, y: -1.7 })).toBeUndefined();
  });

  it('uses the column labels of a single-row floor', () => {
    const s: Scene = { floors: [{ x: 0, y: 0, cols: 2, rows: 1, colLabels: ['+0', '+8'] }], steps: [] };
    expect(placeOf(s, { x: 1.2, y: 0.14 })).toBe('column +8');
  });

  it('says column and row on a multi-row floor, rows counted back to front as printed', () => {
    const s: Scene = { floors: [{ x: 0, y: 0, cols: 3, rows: 2 }], steps: [] };
    expect(placeOf(s, { x: 2.1, y: 0.1 })).toBe('column 3, row 1');
    expect(placeOf(s, { x: 0.1, y: 1.1 })).toBe('column 1, row 2');
  });

  it('uses rowLabels and colLabels on a multi-row floor', () => {
    const s: Scene = {
      floors: [{ x: 0, y: 0, cols: 2, rows: 2, colLabels: ['a', 'b'], rowLabels: ['r0', 'r1'] }],
      steps: [],
    };
    expect(placeOf(s, { x: 1.1, y: 1.1 })).toBe('column b, row r1');
  });

  it('gives no position words when the floor prints no numbers', () => {
    const one: Scene = { floors: [{ x: 0, y: 0, cols: 2, rows: 1, numbers: false }], steps: [] };
    expect(placeOf(one, { x: 0.1, y: 0.1 })).toBeUndefined();
    const two: Scene = {
      floors: [
        { x: 0, y: 0, cols: 2, rows: 1, numbers: false, label: 'heap' },
        { x: 0, y: 4, cols: 2, rows: 1, label: 'toast' },
      ],
      steps: [],
    };
    expect(placeOf(two, { x: 0.1, y: 0.1 })).toBe('heap');
    expect(blockName(two, { id: 'a', x: 0.1, y: 0.1 })).toBe('Block a on heap');
  });

  it('adds the floor label when the scene has several floors', () => {
    const two: Scene = {
      floors: [
        { x: 0, y: 0, cols: 4, rows: 1, label: 'heap' },
        { x: 0, y: 4, cols: 4, rows: 1, label: 'toast' },
      ],
      steps: [],
    };
    expect(placeOf(two, { x: 2.1, y: 4.1 })).toBe('tile 3 of toast');
    expect(placeOf(two, { x: 0.1, y: 0.1 })).toBe('tile 1 of heap');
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
    expect(questionProblems(scene([undefined, stop]))).toContain('step 2: an option ends with a full stop');
  });

  it('rejects empty options', () => {
    const empty = { ...choose, options: ['Fine', '  '] };
    expect(questionProblems(scene([undefined, empty]))).toContain('step 2: an option is empty');
  });

  it('rejects an explanation without a full stop', () => {
    const bare = { ...choose, explain: 'It stamps xmax' };
    expect(questionProblems(scene([undefined, bare]))).toContain(
      'step 2: the explanation does not end with a full stop',
    );
    const ask = { ...choose, explain: 'Why is that so?' };
    expect(questionProblems(scene([undefined, ask]))).toContain(
      'step 2: the explanation does not end with a full stop',
    );
  });

  it("rejects a pick when blocks on the previous step's stage share a name", () => {
    const twins: Scene = {
      cols: 8,
      rows: 1,
      steps: [
        { title: 't', body: '', blocks: [b('a', 0.14, '100'), b('c', 0.14, '100')] },
        { title: 't', body: '', blocks: [], ask: { ...pick, answer: 'a' } },
      ],
    };
    expect(questionProblems(twins)).toContain(
      "step 2: blocks on the previous step's stage share a name: Block 100 on tile 1",
    );
  });

  it("rejects a pick when a block label names the answer's state", () => {
    const dead = { ...b('t1', 0.14, '100'), kind: 'dead' as const };
    const labelled = (label: string, legend?: Scene['legend']): Scene => ({
      cols: 8,
      rows: 1,
      legend,
      steps: [
        { title: 't', body: '', blocks: [b('t1', 0.14, '100'), b('t4', 3.14, label)] },
        { title: 't', body: '', blocks: [dead, b('t4', 3.14, label)], ask: pick },
      ],
    });
    // The answer turns dead in the step: a block labelled "dead" (any case) gives it away.
    expect(questionProblems(labelled('Dead'))).toContain("step 2: a block label names the answer's state: Dead");
    // A word from the scene's own legend for that kind.
    const legend = [
      { kind: 'dead' as const, label: 'writing session' },
      { kind: 'live' as const, label: 'live' },
    ];
    expect(questionProblems(labelled(' Writing Session ', legend))).toContain(
      "step 2: a block label names the answer's state:  Writing Session ",
    );
    // Words for other kinds, numbers and names are fine.
    expect(questionProblems(labelled('producer'))).toEqual([]);
    expect(questionProblems(labelled('live'))).toEqual([]);
    expect(questionProblems(labelled('180', legend))).toEqual([]);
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
