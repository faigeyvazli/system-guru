import { describe, expect, it } from 'vitest';
import { legendFor } from '@/lib/iso/labels';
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

  it('works on a scene that went through JSON, with string keys', () => {
    const s = JSON.parse(JSON.stringify(withSwitch({ 2: step('two, full', 3.14), 4: step('four, full') }))) as Scene;
    expect(stepsFor(s, 1).map((x) => x.title)).toEqual(['one', 'two, full', 'three', 'four, full']);
    expect(changedSteps(s)).toEqual([2, 4]);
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
    ['a hype word in a title', withSwitch({ 2: step('a seamless step'), 3: step('b') }), 'hype'],
    ['an exclamation mark in a title', withSwitch({ 2: step('a!'), 3: step('b') }), 'exclamation'],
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

describe('legendFor', () => {
  it('counts kinds that only the replacement steps use, after the own steps', () => {
    const dead = step('two, gone', 0.14, { blocks: [{ id: 'a', x: 0.14, y: 0.14, kind: 'dead' }] });
    expect(legendFor(withSwitch({ 2: dead })).map((e) => e.kind)).toEqual(['live', 'dead']);
    expect(legendFor(base()).map((e) => e.kind)).toEqual(['live']);
  });
});
