import { kubernetes } from './kubernetes';
import { messaging } from './messaging';
import { observability } from './observability';
import { postgres } from './postgres';
import { redis } from './redis';
import type { Course, CourseId, Lesson } from './types';

/** Every course, in the order the home page lists them. */
export const courses: Course[] = [postgres, messaging, redis, kubernetes, observability];

export const courseById = new Map<CourseId, Course>(courses.map((c) => [c.id, c]));

/** Courses with published lessons. */
export const liveCourses = courses.filter((c) => c.status === 'live' && c.lessons.length > 0);

export { courseHref, lessonHref, practiceHref, progressKey, withBase } from './paths';

export interface CourseLesson {
  course: Course;
  lesson: Lesson;
  /** 1-based lesson number within its course. */
  n: number;
}

/** Every published lesson of every course, course by course in reading order. */
export const allLessons = (): CourseLesson[] =>
  courses.flatMap((course) => course.lessons.map((lesson, i) => ({ course, lesson, n: i + 1 })));
