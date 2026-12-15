import { describe, expect, it } from 'vitest';
import { buildSearchIndex, searchLessons } from '@/lib/search';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';

const index = buildSearchIndex(lessons, modules);

describe('buildSearchIndex', () => {
  it('has one entry per lesson, in reading order, with module and step titles', () => {
    expect(index).toHaveLength(lessons.length);
    expect(index[0]).toMatchObject({
      n: 1,
      slug: lessons[0].slug,
      title: lessons[0].title,
      summary: lessons[0].summary,
      module: { number: '01' },
    });
    expect(index[0].steps).toEqual(lessons[0].scene.steps.map((s) => s.title));
  });
});

describe('searchLessons', () => {
  it('returns nothing for an empty or blank query', () => {
    expect(searchLessons(index, '')).toEqual([]);
    expect(searchLessons(index, '   ')).toEqual([]);
  });

  it('matches case-insensitively in titles, summaries, step titles and module titles', () => {
    const slugs = (q: string) => searchLessons(index, q).map((r) => r.entry.slug);
    expect(slugs('VACUUM')).toContain('vacuum-cleans-up');
    expect(slugs('toast')).toContain('toast');
  });

  it('ranks title matches first, then summary, then step, then module, each in reading order', () => {
    const results = searchLessons(index, 'index');
    const ranks = results.map((r) => ['title', 'summary', 'step', 'module'].indexOf(r.field));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    for (let i = 1; i < results.length; i++) {
      if (results[i].field === results[i - 1].field) expect(results[i].entry.n).toBeGreaterThan(results[i - 1].entry.n);
    }
  });

  it('says which step matched', () => {
    const r = searchLessons(index, index[0].steps[1].toLowerCase()).find((x) => x.entry.n === 1);
    expect(r).toMatchObject({ field: expect.stringMatching(/title|step/) });
    if (r?.field === 'step') expect(r.step).toBe(index[0].steps[1]);
  });

  it('returns nothing for a word no lesson uses', () => {
    expect(searchLessons(index, 'zzzz-no-such-word')).toEqual([]);
  });
});
