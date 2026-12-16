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
