import type { Lesson, Module } from '@/lessons/types';

export interface SearchEntry {
  n: number;
  slug: string;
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

export function buildSearchIndex(lessons: Lesson[], modules: Module[]): SearchEntry[] {
  const byId = new Map(modules.map((m) => [m.id, m]));
  return lessons.map((l, i) => {
    const m = byId.get(l.module);
    return {
      n: i + 1,
      slug: l.slug,
      title: l.title,
      summary: l.summary,
      steps: l.scene.steps.map((s) => s.title),
      module: { number: m?.number ?? '', title: m?.title ?? '' },
    };
  });
}

/** Case-insensitive substring search. Each lesson appears once, under its best field; ties keep reading order. */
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
  return results.sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field) || a.entry.n - b.entry.n);
}
