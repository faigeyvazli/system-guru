import type { LessonProgress, ProgressStore } from './progress';
import type { Lesson, Module } from '@/courses/types';

export interface CourseItem {
  lesson: Lesson;
  /** 1-based lesson number across the course. */
  n: number;
}
export interface CourseGroup extends Module {
  items: CourseItem[];
}

/** Modules in reading order with their lessons; modules without a published lesson are left out. */
export function courseGroups(lessons: Lesson[], modules: Module[]): CourseGroup[] {
  const numbered = lessons.map((lesson, i) => ({ lesson, n: i + 1 }));
  return modules
    .map((m) => ({ ...m, items: numbered.filter(({ lesson }) => lesson.module === m.id) }))
    .filter((g) => g.items.length > 0);
}

export type LessonStatus = 'new' | 'started' | 'done';

export const lessonStatus = (p: LessonProgress | undefined): LessonStatus => (p?.done ? 'done' : p ? 'started' : 'new');

export function statusCounts(slugs: string[], store: ProgressStore) {
  const counts = { all: slugs.length, started: 0, done: 0, new: 0 };
  for (const s of slugs) counts[lessonStatus(store[s])]++;
  return counts;
}

/** Done lessons count 1, started ones count the share of steps reached, so the bar moves as you read. */
export function moduleProgress(slugs: string[], store: ProgressStore) {
  let done = 0;
  let started = 0;
  let sum = 0;
  for (const s of slugs) {
    const p = store[s];
    if (p?.done) {
      done++;
      sum += 1;
    } else if (p) {
      started++;
      // readProgress already drops entries without steps; this keeps a hand-made store from dividing by 0.
      if (p.total > 0) sum += Math.min(1, (p.max + 1) / p.total);
    }
  }
  return { total: slugs.length, done, started, fraction: slugs.length ? sum / slugs.length : 0 };
}
