/**
 * URLs and progress keys of courses and lessons. Kept apart from the course data so browser scripts can import
 * it without bundling every lesson.
 */
import type { CourseId } from './types';

export const courseHref = (course: CourseId) => `/${course}/`;
export const lessonHref = (course: CourseId, slug: string) => `/${course}/${slug}/`;

/**
 * The key a lesson's progress is saved under. Slugs are unique within a course only, so the course is part
 * of it: "postgres/wal".
 */
export const progressKey = (course: CourseId, slug: string) => `${course}/${slug}`;
