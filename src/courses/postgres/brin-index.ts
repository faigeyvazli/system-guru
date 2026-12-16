import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the BRIN index (back) holds one summary per block range of 128 pages; the heap (front)
 * is drawn one tile per block range. Summary n sits directly behind range n.
 * Summary labels are days of March 2026 (min–max when they differ). Ranges are labelled with
 * their first page number.
 */

const IDX_Y = 0;
const HEAP_Y = 3;

interface Range {
  first: number;
  min: string;
  max: string;
  label: string;
}

const day = (d: number): Range => ({ first: 0, min: `Mar ${d} 00:00`, max: `Mar ${d} 23:59`, label: String(d) });
const RANGES: Range[] = [1, 2, 3, 4, 5, 6, 7].map((d, i) => ({ ...day(d), first: i * 128 }));
const WIDE: Range = { ...RANGES[6], min: 'Mar 1 09:00', label: '1–7' };

type Mode = 'summary' | 'read' | 'skip' | 'none';

const heapBlocks = (count: number, opts: { focus?: number[]; unsummarized?: number } = {}): Block[] =>
  RANGES.slice(0, count).map((r, i) =>
    tup(`h${i}`, i + 1, opts.unsummarized === i ? 'new' : 'live', String(r.first), {
      y0: HEAP_Y,
      focus: opts.focus?.includes(i),
    }),
  );
const summaryBlocks = (count: number, opts: { focus?: number[]; wide?: boolean } = {}): Block[] =>
  RANGES.slice(0, count).map((r, i) => {
    const range = opts.wide && i === 6 ? WIDE : r;
    return tup(`s${i}`, i + 1, 'key', range.label, { y0: IDX_Y, focus: opts.focus?.includes(i) });
  });
const reads = (ns: number[]): Link[] => ns.map((n) => ({ id: `r${n}`, from: `s${n}`, to: `h${n}`, kind: 'sees' }));

const pages = (r: Range) => `${r.first}–${r.first + 127}`;
const rangeRow = (r: Range, mode: Mode): InspectorRow => {
  const cells = mode === 'none' ? [pages(r), 'no summary yet', '—'] : [pages(r), r.min, r.max];
  if (mode === 'read') return row(cells, 'warning', 'read');
  if (mode === 'skip') return row(cells, 'neutral', 'skip');
  if (mode === 'none') return row(cells, 'new', 'read');
  return row(cells, 'key', 'summary');
};
const rowsFor = (count: number, modes: Partial<Record<number, Mode>>, base: Mode, wide = false) =>
  RANGES.slice(0, count).map((r, i) => rangeRow(wide && i === 6 ? WIDE : r, modes[i] ?? base));

export const lesson: Lesson = {
  slug: 'brin-index',
  module: 'indexes',
  title: 'A tiny index for a huge log table',
  summary:
    'When rows arrive in time order, an index does not need every value. Watch an index keep only the smallest and largest timestamp of each 1 MB of table, skip whatever cannot match, and lose its edge when one late row lands in the wrong place. This is BRIN.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 18',
  prerequisites: ['What a table really is', 'How an index finds a row in 3 hops'],
  scene: {
    floors: [
      { x: 0, y: IDX_Y, cols: 7, rows: 1, numbers: false, label: 'logs_at_brin · days of March' },
      { x: 0, y: HEAP_Y, cols: 7, rows: 1, numbers: false, label: 'logs heap · 1 tile = 128 pages' },
    ],
    legend: [
      { kind: 'key', label: 'summary: min–max day' },
      { kind: 'live', label: '128 heap pages' },
      { kind: 'new', label: 'pages with no summary' },
    ],
    inspector: {
      title: 'Block ranges',
      hint: 'one row per 128 heap pages',
      columns: ['heap pages', 'min at', 'max at'],
    },
    steps: [
      {
        title: 'A log table grows in time order',
        body: `<p>A <code>logs</code> table only ever gets new rows, each stamped with the current time in <code>at</code>. With no free space in older pages, PostgreSQL adds each row at the end of the table, so the oldest rows sit in the first pages and the newest in the last.</p>
<p>Each tile here is 128 pages, 1 MB of table, holding about a day of logs. A B-tree on <code>at</code> would store every one of those timestamps again.</p>`,
        code: `CREATE TABLE logs (at timestamptz NOT NULL, msg text);
-- rows arrive in time order: Mar 1, Mar 2, ... Mar 6`,
        blocks: heapBlocks(6, { focus: [0, 1, 2, 3, 4, 5] }),
        rows: RANGES.slice(0, 6).map((r) => row([pages(r), r.min, r.max], 'live', 'pages')),
      },
      {
        title: 'BRIN keeps a min and a max',
        body: `<p>A <em>BRIN index</em>, short for block range index, keeps one small summary per range of 128 pages: the smallest and largest <code>at</code> in that range. It stores nothing per row.</p>
<p>That makes it tiny. On a 10 GB log table with 100 million rows, a B-tree on <code>at</code> takes about 2 GB; a BRIN index takes well under 1 MB.</p>`,
        code: `CREATE INDEX logs_at_brin ON logs USING brin (at);
-- pages_per_range = 128 by default

SELECT pg_size_pretty(pg_relation_size('logs_at_brin'));`,
        blocks: [...summaryBlocks(6, { focus: [0, 1, 2, 3, 4, 5] }), ...heapBlocks(6)],
        rows: rowsFor(6, {}, 'summary'),
      },
      {
        title: 'Skip every range that cannot match',
        body: `<p>To find March 5, PostgreSQL compares the condition with each summary. A range whose largest value comes before March 5, or whose smallest comes after it, cannot hold a match, so its pages are never read.</p>
<p>Only one range overlaps: pages 512 to 639. PostgreSQL reads those 128 pages and nothing else. The plan shows the count as <code>Heap Blocks: lossy=128</code>.</p>`,
        code: `EXPLAIN (ANALYZE)
SELECT count(*) FROM logs
WHERE at >= '2026-03-05' AND at < '2026-03-06';
-- Bitmap Heap Scan on logs
--   Heap Blocks: lossy=128
--   -> Bitmap Index Scan on logs_at_brin`,
        blocks: [...summaryBlocks(6, { focus: [4] }), ...heapBlocks(6, { focus: [4] })],
        links: reads([4]),
        rows: rowsFor(6, { 4: 'read' }, 'skip'),
      },
      {
        title: 'It finds pages, not rows',
        body: `<p>The index can only say "the rows you want are somewhere in these pages". A result like that is called <em>lossy</em>: PostgreSQL reads every row on those 128 pages and checks the condition again.</p>
<p>Rows on those pages that fail the condition are thrown away at this step, and <code>EXPLAIN ANALYZE</code> counts them as Rows Removed by Index Recheck. In this tidy example almost none are; when a range only partly matches, many can be.</p>`,
        code: `-- Bitmap Heap Scan on logs
--   Recheck Cond: ((at >= ...) AND (at < ...))
--   Rows Removed by Index Recheck: …
--   Heap Blocks: lossy=128`,
        blocks: [...summaryBlocks(6), ...heapBlocks(6, { focus: [4] })],
        links: reads([4]),
        rows: rowsFor(6, { 4: 'read' }, 'skip'),
      },
      {
        title: 'New pages have no summary yet',
        body: `<p>March 7 fills new pages, 768 to 895. Adding pages does not add a summary, so this range has none yet. A range without a summary might hold anything, so every query has to read it.</p>
<p>The March 5 query now reads two ranges: the one that matches, and the new one. Until that range gets a summary, every query on this column pays for it.</p>`,
        code: `-- same query, after March 7 was loaded
--   Heap Blocks: lossy=256`,
        ask: {
          kind: 'choose',
          prompt:
            'March 7 fills new pages, 768 to 895, and no summary exists for them yet. How does the March 5 query treat that range?',
          options: [
            'It skips the range, because with no summary nothing can match',
            'It reads the range, because without a summary it might hold anything',
            'It builds the summary first, then decides whether to read it',
          ],
          answer: 1,
          explain:
            'A range without a summary might hold anything, so every query has to read it until VACUUM or another summarization adds one.',
        },
        blocks: [...summaryBlocks(6, { focus: [4] }), ...heapBlocks(7, { focus: [4, 6], unsummarized: 6 })],
        links: reads([4]),
        rows: rowsFor(7, { 4: 'read', 6: 'none' }, 'skip'),
      },
      {
        title: 'Summaries are filled in later',
        body: `<p>VACUUM, autovacuum included, adds summaries for ranges that are complete. The <code>autosummarize</code> option asks autovacuum to do it as soon as inserts move on to the next range. <code>brin_summarize_new_values()</code> also summarizes the last, partly filled range.</p>
<p>Now the new range has its summary, March 7, and the March 5 query is back to one range.</p>`,
        code: `SELECT brin_summarize_new_values('logs_at_brin');  -- ranges summarized: 1

ALTER INDEX logs_at_brin SET (autosummarize = on);`,
        blocks: [...summaryBlocks(7, { focus: [6] }), ...heapBlocks(7)],
        rows: rowsFor(7, { 6: 'summary' }, 'summary'),
      },
      {
        title: 'One late row widens a range',
        body: `<p>A backfill job inserts a few rows from March 1. They go where there is room: the end of the table, in the March 7 range. An insert into a summarized range widens its summary at once, so it now reads March 1 to March 7.</p>
<p>A query for March 1 must now read that range too: 128 pages for a few rows. Updates do the same harm, because an UPDATE can write the new row version on another page.</p>`,
        code: `INSERT INTO logs VALUES ('2026-03-01 09:00', 'late');

SELECT count(*) FROM logs
WHERE at >= '2026-03-01' AND at < '2026-03-02';
--   Heap Blocks: lossy=256`,
        ask: {
          kind: 'pick',
          prompt:
            'A backfill job inserts a row stamped March 1. Older pages have no free space, so the row is written at the end of the table. Which summary gets wider?',
          answer: 's6',
          explain:
            'The row lands in the last block range, and an insert into a summarized range updates its summary at once, here to cover March 1 to March 7.',
        },
        blocks: [...summaryBlocks(7, { focus: [0, 6], wide: true }), ...heapBlocks(7, { focus: [0, 6] })],
        links: reads([0, 6]),
        rows: rowsFor(7, { 0: 'read', 6: 'read' }, 'skip', true),
      },
      {
        title: 'Check the order before you choose BRIN',
        body: `<p>BRIN works when a column follows the physical order of the table. <code>pg_stats.correlation</code> measures that: near 1 or −1 is good; near 0 means the values are scattered, and a B-tree is the better choice.</p>
<p>For tables with a few rows out of place, PostgreSQL 14 added <code>minmax_multi</code> operator classes. They keep several smaller intervals per range, so one outlier does not stretch the whole summary.</p>`,
        code: `SELECT correlation FROM pg_stats
WHERE tablename = 'logs' AND attname = 'at';  -- close to 1

CREATE INDEX logs_at_brin_mm
  ON logs USING brin (at timestamptz_minmax_multi_ops);`,
        blocks: [...summaryBlocks(7, { wide: true }), ...heapBlocks(7)],
        rows: rowsFor(7, {}, 'summary', true),
      },
    ],
  },
  takeaways: [
    'BRIN stores one summary per range of pages (128 by default), such as the minimum and maximum value, instead of one entry per row.',
    'It is tiny and cheap to maintain, and it works only when the column follows the physical order of rows, as timestamps in an append-only table do.',
    'Results are lossy: PostgreSQL reads whole ranges and rechecks every row in them.',
    'New ranges have no summary until VACUUM, autosummarize or brin_summarize_new_values() adds one; until then every query reads them.',
    'Out-of-order rows widen summaries. Check pg_stats.correlation, and consider minmax_multi operator classes (PostgreSQL 14+).',
  ],
  further: [
    { label: 'BRIN indexes', href: 'https://www.postgresql.org/docs/current/brin.html' },
    {
      label: 'CREATE INDEX: pages_per_range and autosummarize',
      href: 'https://www.postgresql.org/docs/current/sql-createindex.html#SQL-CREATEINDEX-STORAGE-PARAMETERS',
    },
    {
      label: 'BRIN index functions',
      href: 'https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-INDEX',
    },
    { label: 'pg_stats: correlation', href: 'https://www.postgresql.org/docs/current/view-pg-stats.html' },
  ],
};
