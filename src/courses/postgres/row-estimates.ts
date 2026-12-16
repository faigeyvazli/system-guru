import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage, back to front: the most-common-values list of `status` (bar height follows frequency),
 * the histogram of `id` (every bucket holds the same number of rows, so every bar is the same height)
 * and the tickets heap. One histogram tile is 20 buckets and sits right behind the heap tile with the
 * same ids, until the flood doubles the table. Heap tiles are 200,000 rows, labelled with their first id.
 */

const MCV_Y = 0;
const HIST_Y = 3;
const HEAP_Y = 6;

type Freqs = { value: string; freq: string; h: number }[];
const BEFORE: Freqs = [
  { value: 'closed', freq: '0.70', h: 0.95 },
  { value: 'open', freq: '0.20', h: 0.45 },
  { value: 'spam', freq: '0.10', h: 0.35 },
];
const AFTER: Freqs = [
  { value: 'spam', freq: '0.55', h: 0.8 },
  { value: 'closed', freq: '0.35', h: 0.6 },
  { value: 'open', freq: '0.10', h: 0.35 },
];

const mcv = (freqs: Freqs, focus: string[] = []): Block[] =>
  freqs.map((f, i) => ({
    ...tup(`mcv-${f.value}`, i + 1, 'snapshot', f.freq, { y0: MCV_Y, focus: focus.includes(f.value) }),
    h: f.h,
  }));

const HIST_1M = ['200K', '400K', '600K', '800K', '1M'];
const HIST_2M = ['400K', '800K', '1.2M', '1.6M', '2M'];
const hist = (labels = HIST_1M, focus: number[] = []): Block[] =>
  labels.map((l, i) => tup(`hist${i}`, i + 1, 'snapshot', l, { y0: HIST_Y, focus: focus.includes(i) }));

const HEAP = ['1', '200K', '400K', '600K', '800K', '1M', '1.2M', '1.4M', '1.6M', '1.8M'];
const heap = (count: number, opts: { focus?: number[]; unseenFrom?: number } = {}): Block[] =>
  HEAP.slice(0, count).map((l, i) =>
    tup(`heap${i}`, i + 1, opts.unseenFrom !== undefined && i >= opts.unseenFrom ? 'new' : 'live', l, {
      y0: HEAP_Y,
      focus: opts.focus?.includes(i),
    }),
  );
const ALL5 = [0, 1, 2, 3, 4];

const stat = (input: string, value: string, gives = '—'): InspectorRow => row([input, value, gives], 'neutral', 'stat');
const estimate = (input: string, value: string, gives: string): InspectorRow =>
  row([input, value, gives], 'redirect', 'estimate');
const actual = (input: string, gives: string): InspectorRow => row([input, 'counted', gives], 'live', 'actual');
const off = (input: string, value: string, gives: string): InspectorRow => row([input, value, gives], 'warning', 'off');

const mcvRows = (freqs: Freqs) => [
  stat('most_common_vals', `{${freqs.map((f) => f.value).join(',')}}`),
  stat('most_common_freqs', `{${freqs.map((f) => f.freq).join(',')}}`),
];

export const lesson: Lesson = {
  slug: 'row-estimates',
  module: 'planner',
  title: 'How PostgreSQL guesses row counts',
  summary:
    'Before it runs a query, PostgreSQL has to guess how many rows each step returns. Watch it read a 30,000-row sample, keep a list of common values and a histogram, turn a WHERE clause into a number, and get it wrong once the sample is old. These are planner statistics.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['What a table really is'],
  scene: {
    floors: [
      { x: 0, y: MCV_Y, cols: 3, rows: 1, numbers: false, label: 'status · most common' },
      { x: 0, y: HIST_Y, cols: 5, rows: 1, numbers: false, label: 'id histogram · 1 tile = 20 buckets' },
      { x: 0, y: HEAP_Y, cols: 10, rows: 1, numbers: false, label: 'tickets heap · 1 tile = 200,000 rows' },
    ],
    legend: [
      { kind: 'snapshot', label: 'statistics in pg_stats' },
      { kind: 'live', label: 'rows the last ANALYZE saw' },
      { kind: 'new', label: 'rows added since' },
    ],
    inspector: {
      title: 'What the planner knows',
      hint: 'from <code>pg_class</code> and <code>pg_stats</code>; sampled values vary a little per run',
      columns: ['input', 'value', 'gives'],
    },
    steps: [
      {
        title: 'The planner guesses before it runs',
        body: `<p>Before PostgreSQL runs a query, the <em>planner</em> picks how to run it: which index, which join, in what order. Every choice depends on how many rows each step returns. It cannot count them first, because counting costs as much as running the query.</p>
<p>So it guesses from a summary of the table. This <code>tickets</code> table has 1,000,000 rows and no summary yet: <code>reltuples</code> is -1, which since PostgreSQL 14 means "never vacuumed or analyzed".</p>`,
        code: `CREATE TABLE tickets (id int, status text);
INSERT INTO tickets
SELECT g, CASE WHEN g % 10 < 7 THEN 'closed'
               WHEN g % 10 < 9 THEN 'open'
               ELSE 'spam' END
FROM generate_series(1, 1000000) g;

SELECT reltuples FROM pg_class WHERE relname = 'tickets';
-- -1, until autovacuum or you run ANALYZE`,
        blocks: heap(5, { focus: ALL5 }),
        rows: [stat('pg_class.reltuples', '-1', 'never analyzed'), actual('rows in tickets', '1,000,000')],
      },
      {
        title: 'ANALYZE reads a sample',
        body: `<p><code>ANALYZE</code> builds the summary. It does not read every row: it picks 300 × <code>default_statistics_target</code> rows at random across the table, 30,000 at the default target of 100. That is 3% of this table, and still 30,000 rows for a table of a billion.</p>
<p>From the sample it computes <em>statistics</em> for each column and stores them in <code>pg_statistic</code>, readable through the <code>pg_stats</code> view. The row and page counts go into <code>pg_class</code>.</p>`,
        code: `ANALYZE tickets;

SELECT relpages, reltuples FROM pg_class WHERE relname = 'tickets';
-- 5406 | 1e+06`,
        blocks: [...mcv(BEFORE, ['closed', 'open', 'spam']), ...hist(HIST_1M, ALL5), ...heap(5, { focus: ALL5 })],
        rows: [
          stat('sample', '300 × 100', '30,000 rows'),
          stat('pg_class.reltuples', '1,000,000'),
          stat('pg_class.relpages', '5,406', '8 KB pages'),
        ],
      },
      {
        title: 'Common values get a list',
        body: `<p>For each column, <code>pg_stats</code> keeps the <em>most common values</em> in the sample and how often each appeared. <code>status</code> has only three values, so all three are on the list: <code>closed</code> 0.70, <code>open</code> 0.20 and <code>spam</code> 0.10, give or take a little from sampling.</p>
<p>For <code>WHERE status = 'open'</code> the planner looks the value up and multiplies its frequency by the row count: 0.20 × 1,000,000, about 200,000 rows. The real count is 200,000.</p>`,
        code: `SELECT most_common_vals, most_common_freqs
FROM pg_stats WHERE tablename = 'tickets' AND attname = 'status';
-- {closed,open,spam} | {0.7,0.2,0.1}  (about)

EXPLAIN SELECT * FROM tickets WHERE status = 'open';
-- rows=200000, or very close`,
        blocks: [...mcv(BEFORE, ['open']), ...hist(), ...heap(5)],
        rows: [
          ...mcvRows(BEFORE),
          estimate("status = 'open'", '0.20 × 1,000,000', '≈ 200,000'),
          actual("status = 'open'", '200,000'),
        ],
      },
      {
        title: 'A value that is not on the list',
        body: `<p><code>WHERE status = 'lost'</code> asks for a value that is not on the list. The planner takes the share of rows the list does not cover and splits it evenly among the other distinct values. Here the list covers the whole sample, so no share is left.</p>
<p>The planner never estimates fewer than 1 row, so the estimate is 1. That is right this time: there are no lost tickets. A value added since the last <code>ANALYZE</code> gets the same tiny estimate.</p>`,
        code: `EXPLAIN SELECT * FROM tickets WHERE status = 'lost';
-- rows=1

-- share for a value not on the list:
-- (1 − sum of frequencies − null_frac) / (n_distinct − values on the list)`,
        blocks: [...mcv(BEFORE), ...hist(), ...heap(5)],
        rows: [
          ...mcvRows(BEFORE),
          stat('n_distinct', '3', 'all on the list'),
          estimate("status = 'lost'", '1 − 1.0 = nothing left', '1 (minimum)'),
          actual("status = 'lost'", '0'),
        ],
      },
      {
        title: 'Ranges use a histogram',
        body: `<p>Every <code>id</code> is different, so no value is more common than another. For a column like this, <code>pg_stats</code> keeps a <em>histogram</em>: 101 boundary values that cut the sampled ids into 100 buckets with the same number of rows each, here about 10,000 ids per bucket.</p>
<p>Buckets hold equal rows, not equal ranges: where values crowd together, the boundaries sit closer. On the stage one tile stands for 20 buckets, the 200,000 ids in the heap tile in front of it.</p>`,
        code: `SELECT n_distinct, array_length(histogram_bounds, 1)
FROM pg_stats WHERE tablename = 'tickets' AND attname = 'id';
-- -1 | 101     (n_distinct -1: every value is distinct)`,
        blocks: [...mcv(BEFORE), ...hist(HIST_1M, ALL5), ...heap(5)],
        rows: [
          stat('n_distinct', '-1', 'all distinct'),
          stat('histogram_bounds', '{≈1, …, ≈1000000}', '101 values'),
          stat('one bucket', '≈ 10,000 ids', '0.01 of rows'),
        ],
      },
      {
        title: 'Counting buckets',
        body: `<p>For <code>WHERE id &lt; 255000</code> the planner walks the boundaries. 25 buckets end below 255,000, so they count in full: 25 of 100, or 0.25. The next bucket runs from about 250,000 to 260,000. Inside a bucket the planner assumes values are spread evenly, so it takes half of it: 0.005.</p>
<p>That gives 0.255 × 1,000,000, about 255,000 rows. The real count is 254,999. The estimate is only as close as the sample, but it is close.</p>`,
        code: `EXPLAIN SELECT * FROM tickets WHERE id < 255000;
-- rows=255000, or very close`,
        ask: {
          kind: 'pick',
          prompt:
            'The planner counts buckets for <code>id &lt; 255000</code>. Each histogram tile is labelled with the highest id it covers. Which tile holds the bucket that contains id 255,000?',
          answer: 'hist1',
          explain:
            'Each tile is 20 buckets, and the tile labelled 400K covers ids from about 200,000 to 400,000, so the bucket around 255,000 sits there.',
        },
        blocks: [...mcv(BEFORE), ...hist(HIST_1M, [0, 1]), ...heap(5, { focus: [0, 1] })],
        rows: [
          stat('full buckets', '25 of 100', '0.25'),
          stat('bucket 250K–260K', 'half of 0.01', '0.005'),
          estimate('id < 255000', '0.255 × 1,000,000', '≈ 255,000'),
          actual('id < 255000', '254,999'),
        ],
      },
      {
        title: 'AND multiplies the fractions',
        body: `<p>With two conditions, <code>status = 'open' AND id &lt; 255000</code>, the planner multiplies their fractions: 0.20 × 0.255 = 0.051, about 51,000 rows. Multiplying assumes the columns are <em>independent</em>: knowing a ticket's id tells you nothing about its status.</p>
<p>Here that holds, because every stretch of ids has the same mix of statuses, and the real count is 51,000. When two columns move together, such as city and ZIP code, the product is far too small. A later lesson covers that case.</p>`,
        code: `EXPLAIN SELECT * FROM tickets
WHERE status = 'open' AND id < 255000;
-- rows=51000, or close`,
        blocks: [...mcv(BEFORE, ['open']), ...hist(HIST_1M, [0, 1]), ...heap(5, { focus: [0, 1] })],
        rows: [
          estimate("status = 'open'", 'from the list', '0.20'),
          estimate('id < 255000', 'from the histogram', '0.255'),
          estimate('both', '0.20 × 0.255 × 1,000,000', '≈ 51,000'),
          actual('both', '51,000'),
        ],
      },
      {
        title: 'Statistics go stale',
        body: `<p>A bot files 1,000,000 spam tickets. Right after the insert, the planner still uses the old statistics, with one correction: it scales <code>reltuples</code> to the table's current size in pages, so it knows the table has about doubled.</p>
<p>The frequencies are still the old ones, though. For <code>status = 'spam'</code> it expects 0.10 × 2,000,000, about 200,000 rows. The real count is 1,100,000. A plan chosen for 200,000 rows can be a poor fit for five times as many.</p>`,
        code: `INSERT INTO tickets
SELECT g, 'spam' FROM generate_series(1000001, 2000000) g;

EXPLAIN SELECT * FROM tickets WHERE status = 'spam';
-- rows=200000 or so, until the next ANALYZE`,
        ask: {
          kind: 'choose',
          prompt:
            "A bot adds 1,000,000 spam tickets and nobody runs <code>ANALYZE</code>. What does the planner estimate for <code>status = 'spam'</code>?",
          options: [
            'About 100,000 rows, from the old row count',
            'About 200,000 rows, the old frequency times the new table size',
            'About 1,100,000 rows, the real count',
          ],
          answer: 1,
          explain:
            "The planner scales the row count to the table's new size but still uses the old frequency of 0.10, so it expects about 200,000 spam rows.",
        },
        blocks: [...mcv(BEFORE, ['spam']), ...hist(), ...heap(10, { unseenFrom: 5, focus: [5, 6, 7, 8, 9] })],
        rows: [
          stat('rows, scaled by pages', '1,000,000 × 2', '≈ 2,000,000'),
          off("status = 'spam'", '0.10 × 2,000,000', '≈ 200,000'),
          actual("status = 'spam'", '1,100,000'),
        ],
      },
      {
        title: 'ANALYZE again',
        body: `<p>Autovacuum runs <code>ANALYZE</code> once about 10% of a table has changed: 50 rows plus 10% of <code>reltuples</code> by default. It checks every minute, so this happens soon; after a big load you can run <code>ANALYZE</code> yourself. The new sample sees the flood: <code>spam</code> 0.55, <code>closed</code> 0.35, <code>open</code> 0.10.</p>
<p>The spam estimate becomes about 1,100,000 rows. Statistics are a picture of the table at the last <code>ANALYZE</code>, and every estimate is only as good as that picture.</p>`,
        code: `ANALYZE tickets;

EXPLAIN SELECT * FROM tickets WHERE status = 'spam';
-- rows=1100000, or very close`,
        blocks: [...mcv(AFTER, ['spam']), ...hist(HIST_2M), ...heap(10)],
        rows: [
          ...mcvRows(AFTER),
          estimate("status = 'spam'", '0.55 × 2,000,000', '≈ 1,100,000'),
          actual("status = 'spam'", '1,100,000'),
        ],
      },
    ],
  },
  takeaways: [
    'The planner cannot count rows before it runs a query, so it estimates them from statistics that ANALYZE collects from a sample of 300 × default_statistics_target rows (30,000 by default).',
    'Common values get a list with their frequencies; other values share what is left. Ranges are estimated from a histogram of 100 equal-population buckets, interpolating inside one bucket.',
    'Conditions joined by AND are multiplied, which assumes the columns are independent.',
    'Statistics describe the table at the last ANALYZE. After a big load or delete, run ANALYZE rather than waiting for autovacuum.',
  ],
  further: [
    { label: 'Statistics used by the planner', href: 'https://www.postgresql.org/docs/current/planner-stats.html' },
    { label: 'Row estimation examples', href: 'https://www.postgresql.org/docs/current/row-estimation-examples.html' },
    { label: 'The pg_stats view', href: 'https://www.postgresql.org/docs/current/view-pg-stats.html' },
    { label: 'ANALYZE', href: 'https://www.postgresql.org/docs/current/sql-analyze.html' },
  ],
};
