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
