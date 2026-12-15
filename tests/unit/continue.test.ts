import { describe, expect, it } from 'vitest';
import { pickContinue } from '@/lib/continue';
import type { LessonProgress } from '@/lib/progress';

const order = [
  { slug: 'a', n: 1 },
  { slug: 'b', n: 2 },
  { slug: 'c', n: 3 },
];
const p = (at: number, done = false): LessonProgress => ({ step: 1, max: 1, total: 8, done, at });

describe('pickContinue', () => {
  it('returns nothing without saved progress', () => {
    expect(pickContinue(order, {})).toBeUndefined();
  });

  it('returns the started lesson', () => {
    expect(pickContinue(order, { b: p(10) })).toEqual({ slug: 'b', n: 2 });
  });

  it('prefers the unfinished lesson opened most recently', () => {
    expect(pickContinue(order, { a: p(10), c: p(20) })).toEqual({ slug: 'c', n: 3 });
  });

  it('skips finished lessons and falls back to the first unfinished one', () => {
    expect(pickContinue(order, { a: p(30, true) })).toEqual({ slug: 'b', n: 2 });
  });

  it('returns nothing when every lesson is done', () => {
    expect(pickContinue(order, { a: p(1, true), b: p(2, true), c: p(3, true) })).toBeUndefined();
  });

  // Saved progress for lessons that were removed or renamed is ignored (spec: "unknown slugs are ignored").
  it('returns nothing when only unknown lessons were saved', () => {
    expect(pickContinue(order, { removed: p(5) })).toBeUndefined();
  });

  it('ignores unknown lessons next to known ones', () => {
    expect(pickContinue(order, { removed: p(50), a: p(5, true) })).toEqual({ slug: 'b', n: 2 });
  });
});
