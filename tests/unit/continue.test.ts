import { describe, expect, it } from 'vitest';
import { continueLabel, pickContinue } from '@/lib/continue';
import type { LessonProgress } from '@/lib/progress';

const e = (key: string, n: number) => ({ key, href: `/x/${key}/`, n });
const order = [e('a', 1), e('b', 2), e('c', 3)];
const p = (at: number, done = false): LessonProgress => ({ step: 1, max: 1, total: 8, done, at });

describe('pickContinue', () => {
  it('returns nothing without saved progress', () => {
    expect(pickContinue(order, {})).toBeUndefined();
  });

  it('returns the started lesson', () => {
    expect(pickContinue(order, { b: p(10) })).toEqual(e('b', 2));
  });

  it('prefers the unfinished lesson opened most recently', () => {
    expect(pickContinue(order, { a: p(10), c: p(20) })).toEqual(e('c', 3));
  });

  it('skips finished lessons and falls back to the first unfinished one', () => {
    expect(pickContinue(order, { a: p(30, true) })).toEqual(e('b', 2));
  });

  it('returns nothing when every lesson is done', () => {
    expect(pickContinue(order, { a: p(1, true), b: p(2, true), c: p(3, true) })).toBeUndefined();
  });

  // Saved progress for lessons that were removed or renamed is ignored (spec: "unknown slugs are ignored").
  it('returns nothing when only unknown lessons were saved', () => {
    expect(pickContinue(order, { removed: p(5) })).toBeUndefined();
  });

  it('ignores unknown lessons next to known ones', () => {
    expect(pickContinue(order, { removed: p(50), a: p(5, true) })).toEqual(e('b', 2));
  });

  it('picks across courses by key: the most recent unfinished lesson of any course', () => {
    const both = [e('postgres/wal', 1), e('postgres/toast', 2), e('messaging/pub-sub', 1)];
    expect(pickContinue(both, { 'postgres/wal': p(10), 'messaging/pub-sub': p(20) })).toEqual(
      e('messaging/pub-sub', 1),
    );
  });
});

describe('continueLabel', () => {
  it('names the verb, the course and the lesson', () => {
    expect(continueLabel('Continue', { course: 'Messaging', n: 19 })).toEqual({
      verb: 'Continue',
      course: 'Messaging',
      detail: 'Lesson 19',
    });
    expect(continueLabel('Start', { course: 'PostgreSQL', n: 1 })).toEqual({
      verb: 'Start',
      course: 'PostgreSQL',
      detail: 'Lesson 1',
    });
  });

  it('names the lesson instead when there is no course name', () => {
    expect(continueLabel('Continue', { n: 3 })).toEqual({ verb: 'Continue', course: 'lesson 3', detail: '' });
  });
});
