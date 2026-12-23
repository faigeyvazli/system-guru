import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { courseById, practiceHref } from '@/courses';
import { markCounts, markSummary, readMarks, setMark } from '@/lib/practice';
import { practiceSets } from '@/practice';
import { situationProblems } from '@/practice/check';

describe('situations', () => {
  for (const set of practiceSets) {
    const slugs = new Set(courseById.get(set.course)?.lessons.map((l) => l.slug));
    it(`${set.course}: slugs are unique`, () => {
      expect(new Set(set.situations.map((s) => s.slug)).size).toBe(set.situations.length);
    });
    for (const s of set.situations)
      it(`${set.course}/${s.slug} follows the rules`, () => expect(situationProblems(s, slugs)).toEqual([]));
  }

  it('the checker reports what is wrong', () => {
    const good = practiceSets[0].situations[0];
    const slugs = new Set(good.lessons);
    const bad = { ...good, hint: 'Look <b>here</b>!', covers: ['one'], lessons: ['no-such-lesson'] };
    const found = situationProblems(bad, slugs).join('\n');
    for (const word of ['only <code>', 'exclamation', '3 to 6 points', 'no such lesson']) expect(found).toContain(word);
  });
});

it('builds practice addresses', () => {
  expect(practiceHref()).toBe('/practice/');
  expect(practiceHref('postgres')).toBe('/practice/postgres/');
  expect(practiceHref('postgres', 'old-logs')).toBe('/practice/postgres/old-logs/');
});

describe('marks', () => {
  const KEY = 'system-guru:practice:v1';
  let data: Map<string, string>;
  beforeEach(() => {
    data = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    });
    vi.stubGlobal('window', new EventTarget());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('saves, replaces and forgets a mark', () => {
    setMark('postgres/a', 'again');
    setMark('postgres/a', 'got');
    setMark('postgres/b', 'again');
    expect(readMarks()).toEqual({ 'postgres/a': 'got', 'postgres/b': 'again' });
    setMark('postgres/a', undefined);
    expect(readMarks()).toEqual({ 'postgres/b': 'again' });
  });

  it('ignores data that is not its own', () => {
    data.set(KEY, '{"a":"got","b":"maybe","c":3}');
    expect(readMarks()).toEqual({ a: 'got' });
    for (const raw of ['{oops', '[]', 'null']) {
      data.set(KEY, raw);
      expect(readMarks()).toEqual({});
    }
  });

  it('counts and words them', () => {
    const store = { a: 'got', b: 'again' } as const;
    expect(markCounts(['a', 'b', 'c'], store)).toEqual({ all: 3, got: 1, again: 1, new: 1 });
    expect(markSummary(['a', 'b', 'c'], store)).toBe('1 of 3 got it · 1 to review');
    expect(markSummary(['c'], store)).toBe('Not started');
  });
});
