import { describe, expect, it } from 'vitest';
import { buildSearchIndex, groupByCourse, highlight, searchLessons, snippet } from '@/lib/search';
import { liveCourses } from '@/courses';
import { postgres } from '@/courses/postgres';

const index = buildSearchIndex(liveCourses);
const { lessons } = postgres;

describe('buildSearchIndex', () => {
  it('has one entry per lesson, in reading order, with module and step titles', () => {
    expect(index).toHaveLength(liveCourses.reduce((n, c) => n + c.lessons.length, 0));
    expect(index[0]).toMatchObject({
      n: 1,
      slug: lessons[0].slug,
      href: `/postgres/${lessons[0].slug}/`,
      course: { id: 'postgres', short: 'PostgreSQL' },
      title: lessons[0].title,
      summary: lessons[0].summary,
      module: { number: '01' },
    });
    expect(index[0].steps).toEqual(lessons[0].scene.steps.map((s) => s.title));
  });
});

describe('searchLessons', () => {
  it('keeps index order (course, then lesson) among equal matches across courses', () => {
    const a = { ...index[1], slug: 'x', course: { id: 'messaging', short: 'Messaging' }, n: 1 };
    const results = searchLessons([index[1], a], index[1].title);
    expect(results.map((r) => r.entry.course.id)).toEqual(['postgres', 'messaging']);
  });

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
    // Reading order runs course by course (lesson numbers restart in each course), so compare places in the index.
    const place = results.map((r) => index.indexOf(r.entry));
    for (let i = 1; i < results.length; i++) {
      if (results[i].field === results[i - 1].field) expect(place[i]).toBeGreaterThan(place[i - 1]);
    }
  });

  it('says which step matched', () => {
    // "unfrozen" is only in one step title of xid-wraparound, in no lesson title, summary or module title.
    expect(searchLessons(index, 'unfrozen')).toEqual([
      {
        entry: expect.objectContaining({ slug: 'xid-wraparound' }),
        field: 'step',
        step: 'Each table tracks its oldest unfrozen row',
      },
    ]);
  });

  it('matches summaries and module titles', () => {
    // "vacuum" is in the summary of vacuum-cleans-up but not in its title.
    expect(searchLessons(index, 'vacuum').find((r) => r.entry.slug === 'vacuum-cleans-up')?.field).toBe('summary');
    // "safety" is only in the module title "Memory and safety".
    const safety = searchLessons(index, 'safety');
    expect(safety.length).toBeGreaterThan(0);
    expect(safety.every((r) => r.field === 'module' && r.entry.module.title === 'Memory and safety')).toBe(true);
  });

  it('returns nothing for a word no lesson uses', () => {
    expect(searchLessons(index, 'zzzz-no-such-word')).toEqual([]);
  });
});

describe('highlight', () => {
  it('marks every case-insensitive match and keeps the original text', () => {
    expect(highlight('Offsets and the offset', 'OFFSET')).toEqual([
      { text: 'Offset', hit: true },
      { text: 's and the ', hit: false },
      { text: 'offset', hit: true },
    ]);
  });

  it('returns the text unmarked for a blank query or no match', () => {
    expect(highlight('WAL', '  ')).toEqual([{ text: 'WAL', hit: false }]);
    expect(highlight('WAL', 'xyz')).toEqual([{ text: 'WAL', hit: false }]);
  });

  it('joins back to the original text', () => {
    const text = 'A topic is a set of append-only files';
    expect(
      highlight(text, 'a')
        .map((s) => s.text)
        .join(''),
    ).toBe(text);
  });
});

describe('snippet', () => {
  const long =
    'Every partition of orders is a numbered log. Its log end offset is the offset the next message will get, and the consumer group commits its own offset.';

  it('keeps short text whole', () => {
    expect(snippet('A short summary about offsets', 'offset')).toBe('A short summary about offsets');
  });

  it('cuts long text around the first match at spaces, with ellipses', () => {
    const s = snippet(long, 'end offset', 20);
    expect(s).toContain('end offset');
    expect(s.startsWith('…')).toBe(true);
    expect(s.endsWith('…')).toBe(true);
    expect(s.length).toBeLessThan(long.length);
    // No word is cut in half.
    for (const word of s.replace(/…/g, '').split(' ')) expect(long.split(/\s+/)).toContain(word);
  });
});

describe('groupByCourse', () => {
  it('groups results by course, best course first, ranking kept inside each group', () => {
    const results = searchLessons(index, 'offset');
    const groups = groupByCourse(results);
    expect(groups.map((g) => g.course.id)).toEqual([...new Set(results.map((r) => r.entry.course.id))]);
    expect(groups.flatMap((g) => g.results)).toHaveLength(results.length);
    for (const g of groups) expect(g.results).toEqual(results.filter((r) => r.entry.course.id === g.course.id));
  });
});
