import { lessonHref } from '@/courses/paths';
import type { Course } from '@/courses/types';

export interface SearchEntry {
  /** 1-based lesson number within its course. */
  n: number;
  slug: string;
  href: string;
  course: { id: string; short: string };
  title: string;
  summary: string;
  steps: string[];
  module: { number: string; title: string };
}
export type SearchField = 'title' | 'summary' | 'step' | 'module';
export interface SearchResult {
  entry: SearchEntry;
  field: SearchField;
  /** The matching step title, when field is 'step'. */
  step?: string;
}

const FIELDS: SearchField[] = ['title', 'summary', 'step', 'module'];

/** One entry per published lesson, course by course in reading order. */
export function buildSearchIndex(courses: Course[]): SearchEntry[] {
  return courses.flatMap((c) => {
    const byId = new Map(c.modules.map((m) => [m.id, m]));
    return c.lessons.map((l, i) => {
      const m = byId.get(l.module);
      return {
        n: i + 1,
        slug: l.slug,
        href: lessonHref(c.id, l.slug),
        course: { id: c.id, short: c.short },
        title: l.title,
        summary: l.summary,
        steps: l.scene.steps.map((s) => s.title),
        module: { number: m?.number ?? '', title: m?.title ?? '' },
      };
    });
  });
}

/** Case-insensitive substring search. Each lesson appears once, under its best field; ties keep index order (course, then lesson). */
export function searchLessons(index: SearchEntry[], query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const has = (s: string) => s.toLowerCase().includes(q);
  const results: SearchResult[] = [];
  for (const entry of index) {
    if (has(entry.title)) results.push({ entry, field: 'title' });
    else if (has(entry.summary)) results.push({ entry, field: 'summary' });
    else {
      const step = entry.steps.find(has);
      if (step) results.push({ entry, field: 'step', step });
      else if (has(entry.module.title)) results.push({ entry, field: 'module' });
    }
  }
  // Array sort is stable, so equal fields keep the index's order.
  return results.sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
}
