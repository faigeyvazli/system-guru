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

/** A piece of text and whether it is part of a match, for drawing highlights without innerHTML. */
export interface Segment {
  text: string;
  hit: boolean;
}

/** Split `text` into matching and non-matching pieces of the query, case-insensitively. */
export function highlight(text: string, query: string): Segment[] {
  const q = query.trim().toLowerCase();
  if (!q) return [{ text, hit: false }];
  const out: Segment[] = [];
  const lower = text.toLowerCase();
  let at = 0;
  for (let i = lower.indexOf(q); i !== -1; i = lower.indexOf(q, i + q.length)) {
    if (i > at) out.push({ text: text.slice(at, i), hit: false });
    out.push({ text: text.slice(i, i + q.length), hit: true });
    at = i + q.length;
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out;
}

/**
 * About `radius` characters of `text` on each side of the first match, cut at spaces, with an ellipsis where
 * text was left out. The whole text when it is short or does not match.
 */
export function snippet(text: string, query: string, radius = 48): string {
  const q = query.trim().toLowerCase();
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i === -1 || text.length <= 2 * radius + q.length) return text;
  let start = Math.max(0, i - radius);
  let end = Math.min(text.length, i + q.length + radius);
  if (start > 0) start = text.indexOf(' ', start) + 1 || start;
  if (end < text.length) end = text.lastIndexOf(' ', end) > i + q.length ? text.lastIndexOf(' ', end) : end;
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

/** Results grouped by course, the course of the best result first; each group keeps the ranking order. */
export function groupByCourse(results: SearchResult[]) {
  const groups = new Map<string, { course: SearchEntry['course']; results: SearchResult[] }>();
  for (const r of results) {
    const g = groups.get(r.entry.course.id) ?? { course: r.entry.course, results: [] };
    g.results.push(r);
    groups.set(r.entry.course.id, g);
  }
  return [...groups.values()];
}
