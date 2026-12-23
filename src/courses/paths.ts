/**
 * URLs and progress keys of courses and lessons. Kept apart from the course data so browser scripts can import
 * it without bundling every lesson.
 */
import type { CourseId } from './types';

/** The folder the site is served from, without a trailing slash: "" locally, "/system-guru" on GitHub Pages. */
const BASE = (import.meta.env.BASE_URL ?? '/').replace(/\/+$/, '');

/** A path inside the site ("/", "/courses/", "/search.json") as the browser must request it. */
export const withBase = (path: string) => `${BASE}${path}`;

export const courseHref = (course: CourseId) => withBase(`/${course}/`);
export const lessonHref = (course: CourseId, slug: string) => withBase(`/${course}/${slug}/`);

export const practiceHref = (course?: CourseId, slug?: string) =>
  withBase(`/${['practice', course, slug].filter(Boolean).join('/')}/`);

/**
 * The key a lesson's progress is saved under. Slugs are unique within a course only, so the course is part
 * of it: "postgres/wal".
 */
export const progressKey = (course: CourseId, slug: string) => `${course}/${slug}`;
