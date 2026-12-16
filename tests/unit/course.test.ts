import { describe, expect, it } from 'vitest';
import { courseGroups, lessonStatus, moduleProgress, statusCounts } from '@/lib/course';
import type { LessonProgress } from '@/lib/progress';
import { postgres } from '@/courses/postgres';

const { lessons, modules } = postgres;

const p = (step: number, total: number, done = false): LessonProgress => ({ step, max: step, total, done, at: 1 });

describe('courseGroups', () => {
  it('lists every module that has a lesson, in order, with course-wide numbers', () => {
    const groups = courseGroups(lessons, modules);
    expect(groups.map((g) => g.id)).toEqual(
      modules.filter((m) => lessons.some((l) => l.module === m.id)).map((m) => m.id),
    );
    expect(groups.flatMap((g) => g.items.map((i) => i.n))).toEqual(lessons.map((_, i) => i + 1));
    expect(groups[0].items[0]).toMatchObject({ n: 1, lesson: lessons[0] });
  });
});

describe('lessonStatus', () => {
  it('is new, started or done', () => {
    expect(lessonStatus(undefined)).toBe('new');
    expect(lessonStatus(p(2, 8))).toBe('started');
    expect(lessonStatus(p(7, 8, true))).toBe('done');
  });
});

describe('statusCounts', () => {
  it('counts each status over the given slugs, ignoring unknown ones', () => {
    const store = { a: p(1, 8), b: p(7, 8, true), gone: p(1, 8) };
    expect(statusCounts(['a', 'b', 'c'], store)).toEqual({ all: 3, started: 1, done: 1, new: 1 });
  });
});

describe('moduleProgress', () => {
  it('gives done and started counts and a 0–1 fraction where a started lesson counts by steps reached', () => {
    const store = { a: p(7, 8, true), b: p(3, 8) };
    const m = moduleProgress(['a', 'b', 'c', 'd'], store);
    expect(m).toMatchObject({ total: 4, done: 1, started: 1 });
    // a = 1, b = (3 + 1) / 8 = 0.5, c = d = 0 → 1.5 / 4
    expect(m.fraction).toBeCloseTo(0.375);
  });
  it('is zero with nothing saved', () => {
    expect(moduleProgress(['a'], {})).toEqual({ total: 1, done: 0, started: 0, fraction: 0 });
  });
  it('does not divide by a zero step count', () => {
    const m = moduleProgress(['a', 'b'], { a: { step: 0, max: 0, total: 0, done: false, at: 1 } });
    expect(Number.isFinite(m.fraction)).toBe(true);
    expect(m.fraction).toBe(0);
  });
});
