import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: shared buffers (back, six numbered slots), the orders data file (front, eight 8 KB pages)
 * and the clock hand, a pillar standing behind the buffer it points at. A buffer's block is named
 * after the page it holds (b-p3), so a page keeps its block while it stays cached; its height follows
 * the usage count (0 to 5). Dirty buffers are amber. Six buffers stand in for the 16,384 of 128 MB.
 */

const BUF_Y = 0;
const FILE_X = 2;
const FILE_Y = 3;
const PAGES = 8;

/** One slot: the page it holds, its usage count and whether it is dirty. */
type Slot = { page: number; usage: number; dirty?: boolean } | null;

const height = (usage: number) => 0.18 + usage * 0.13;

const buffers = (slots: Slot[], focus: number[] = []): Block[] =>
  slots.flatMap((s, i) =>
    s
      ? [
          {
            ...tup(`b-p${s.page}`, i + 1, s.dirty ? 'new' : 'live', `p${s.page}`, {
              y0: BUF_Y,
              focus: focus.includes(i + 1),
            }),
            h: height(s.usage),
          },
        ]
      : [],
  );

const file = (focus: number[] = []): Block[] =>
  Array.from({ length: PAGES }, (_, p) =>
    tup(`f-p${p}`, p + 1, 'header', `p${p}`, { x0: FILE_X, y0: FILE_Y, focus: focus.includes(p) }),
  );

/** The clock hand stands behind buffer n. */
const hand = (n: number, focus = false) => pillar('clock', n - 1 + 0.22, -1.7, 'clock hand', { h: 1.2, focus });

/** Arrow from the clock hand to the buffer it points at (buffer n holds `page`). */
const points = (page: number): Link => ({ id: 'clock-points', from: 'clock', to: `b-p${page}`, kind: 'points' });
const load = (page: number): Link => ({ id: `load-p${page}`, from: `f-p${page}`, to: `b-p${page}`, kind: 'points' });

const slotRows = (slots: Slot[], focus: number[] = []) =>
  slots.map((s, i) =>
    s
      ? row(
          [String(i + 1), `orders page ${s.page}`, String(s.usage), s.dirty ? 'true' : 'false'],
          focus.includes(i + 1) ? 'warning' : s.dirty ? 'new' : 'live',
          focus.includes(i + 1) ? 'look' : s.dirty ? 'dirty' : 'clean',
        )
      : row([String(i + 1), '—', '—', '—'], 'unused', 'free'),
  );

const EMPTY: Slot[] = [null, null, null, null, null, null];
const ONE: Slot[] = [{ page: 3, usage: 1 }, null, null, null, null, null];
const ONE_HIT: Slot[] = [{ page: 3, usage: 2 }, null, null, null, null, null];
const FULL: Slot[] = [
  { page: 3, usage: 3 },
  { page: 0, usage: 5 },
  { page: 5, usage: 1 },
  { page: 1, usage: 2 },
  { page: 6, usage: 1 },
  { page: 2, usage: 4 },
];
const DIRTY: Slot[] = FULL.map((s) => (s?.page === 5 ? { ...s, usage: 2, dirty: true } : s));
/** After the sweep that found room for page 7: two laps from buffer 1, stopping at buffer 5. */
const SWEPT: Slot[] = [
  { page: 3, usage: 1 },
  { page: 0, usage: 3 },
  { page: 5, usage: 0, dirty: true },
  { page: 1, usage: 0 },
  { page: 7, usage: 1 },
  { page: 2, usage: 3 },
];
/** After room was made for page 4: buffer 3 was the victim and had to be written first. */
const EVICTED: Slot[] = [
  { page: 3, usage: 0 },
  { page: 0, usage: 2 },
  { page: 4, usage: 1 },
  { page: 1, usage: 0 },
  { page: 7, usage: 1 },
  { page: 2, usage: 2 },
];

export const lesson: Lesson = {
  slug: 'shared-buffers',
  module: 'memory',
  title: "PostgreSQL's own page cache",
  summary:
    'PostgreSQL never works on the data file directly. Watch pages come into a fixed set of 8 KB slots in memory, get counted each time they are used, change there, and get pushed out by a clock hand when room runs out. These are shared buffers.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['What a table really is', 'Reading EXPLAIN ANALYZE line by line'],
  scene: {
    floors: [
      { x: 0, y: BUF_Y, cols: 6, rows: 1, label: 'shared buffers · buffer number' },
      { x: FILE_X, y: FILE_Y, cols: PAGES, rows: 1, numbers: false, label: 'orders data file · 8 KB pages' },
    ],
    legend: [
      { kind: 'live', label: 'page in a buffer (height = usage)' },
      { kind: 'new', label: 'dirty: changed in memory only' },
      { kind: 'header', label: 'page in the data file' },
      { kind: 'txn', label: 'clock hand' },
    ],
    inspector: {
      title: 'Buffers',
      hint: 'columns as in <code>pg_buffercache</code>; six buffers stand in for thousands',
      columns: ['buffer', 'holds', 'usagecount', 'isdirty'],
    },
    steps: [
      {
        title: 'A fixed set of slots in memory',
        body: `<p>At startup PostgreSQL sets aside one block of memory that every connection shares, divided into 8 KB slots called <em>shared buffers</em>. Each buffer can hold one page of any table or index. The size is set by <code>shared_buffers</code>, typically 128 MB by default: 16,384 buffers.</p>
<p>Queries never read rows straight from the data file. They ask for a page, and PostgreSQL makes sure that page is in a buffer first.</p>`,
        code: `SHOW shared_buffers;  -- 128MB, unless changed

SELECT setting AS buffers, unit
FROM pg_settings WHERE name = 'shared_buffers';
-- 16384 | 8kB`,
        blocks: [...buffers(EMPTY), ...file(), hand(1)],
        rows: slotRows(EMPTY),
      },
      {
        title: 'A miss: read the page in',
        body: `<p>A query needs page 3 of <code>orders</code>. PostgreSQL looks it up in the <em>buffer mapping table</em>, a hash table from (table, file, page number) to buffer number. Page 3 is not there, so this is a miss.</p>
<p>It takes a free buffer, asks the operating system for the 8 KB page and copies it in. <code>EXPLAIN (ANALYZE, BUFFERS)</code> counts that as <code>shared read=1</code>. The new buffer starts with a usage count of 1.</p>`,
        code: `CREATE EXTENSION pg_buffercache;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE ctid = '(3,1)';
-- Tid Scan on orders ...
--   Buffers: shared read=1`,
        blocks: [...buffers(ONE, [1]), ...file([3]), hand(1)],
        links: [load(3)],
        rows: slotRows(ONE),
      },
      {
        title: 'A hit: it is already there',
        body: `<p>Run the same query again. This time the mapping table points straight to buffer 1, so no read happens at all: <code>shared hit=1</code>. Finding a page in a buffer takes far less than a microsecond; a random read from an SSD takes around 100.</p>
<p>Every use of a buffer raises its <em>usage count</em> by one, up to a maximum of 5. Page 3 has now been used twice. The count is how PostgreSQL later tells busy pages from idle ones.</p>`,
        code: `EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE ctid = '(3,1)';
--   Buffers: shared hit=1

SELECT relblocknumber, usagecount, isdirty
FROM pg_buffercache
WHERE relfilenode = pg_relation_filenode('orders');`,
        ask: {
          kind: 'choose',
          prompt:
            'Page 3 is now in buffer 1. You run the same <code>EXPLAIN (ANALYZE, BUFFERS)</code> query again. What does it report?',
          options: [
            '<code>shared read=1</code>, because every query reads its pages again',
            '<code>shared hit=1</code>, because the page is already in a buffer',
            'No buffer counts, because the page is cached',
          ],
          answer: 1,
          explain:
            'The buffer mapping table points straight to buffer 1, so no read happens and the plan counts one <code>shared hit</code>.',
        },
        blocks: [...buffers(ONE_HIT, [1]), ...file(), hand(1)],
        rows: slotRows(ONE_HIT, [1]),
      },
      {
        title: 'Busy pages climb to 5',
        body: `<p>Other queries bring in pages 0, 5, 1, 6 and 2, and keep using some of them. Page 0 is read on almost every query and has reached the maximum, 5. Pages 5 and 6 were used once.</p>
<p>All six buffers are now taken. That is the normal state of a running server: shared buffers fill up soon after startup and stay full. From here on, every new page needs an old one to leave.</p>`,
        code: `SELECT usagecount, count(*)
FROM pg_buffercache
GROUP BY usagecount ORDER BY usagecount;
-- on a busy server, most buffers sit at 1 or at 5`,
        blocks: [...buffers(FULL, [1, 2, 3, 4, 5, 6]), ...file(), hand(1)],
        rows: slotRows(FULL),
      },
      {
        title: 'UPDATE changes the buffer',
        body: `<p>An <code>UPDATE</code> changes a row on page 5. PostgreSQL makes the change in buffer 3 and marks the buffer <em>dirty</em>: its contents now differ from page 5 in the data file, which still holds the old bytes.</p>
<p>Nothing is written to the data file yet. A dirty page can collect many more changes before it is written once. What protects the change from a crash in the meantime is the WAL, the subject of the next lesson.</p>`,
        code: `UPDATE orders SET total = total + 1 WHERE ctid = '(5,1)';

SELECT relblocknumber, isdirty FROM pg_buffercache
WHERE relfilenode = pg_relation_filenode('orders') AND isdirty;
-- 5 | t`,
        blocks: [...buffers(DIRTY, [3]), ...file([5]), hand(1)],
        rows: slotRows(DIRTY, [3]),
      },
      {
        title: 'The clock hand makes room',
        body: `<p>Page 7 is needed and no buffer is free. A <em>clock sweep</em> picks the victim: a hand moves around the buffers, lowers each usage count by one as it passes, and takes the first buffer whose count is already 0 and that no query is using right now.</p>
<p>From buffer 1 it makes a full lap without finding a 0. On the second lap it reaches buffer 5, page 6, which was used only once and is now at 0. Page 7 replaces it. Busy pages survive many laps.</p>`,
        code: `-- no SQL triggers a sweep directly: any read that misses
-- when every buffer is taken runs it
SELECT * FROM orders WHERE ctid = '(7,1)';`,
        ask: {
          kind: 'pick',
          prompt: 'Page 7 is needed and every buffer is taken. Which buffer does the clock sweep give to page 7?',
          answer: 'b-p6',
          explain:
            'The hand lowers every count it passes, and page 6, used only once, is the first buffer to reach 0 that no query is using.',
        },
        blocks: [...buffers(SWEPT, [5]), ...file([7]), hand(5, true)],
        links: [load(7), points(7)],
        rows: slotRows(SWEPT, [5]),
      },
      {
        title: 'A dirty victim is written first',
        body: `<p>Next, page 4 is needed. The hand moves on: buffer 6 drops to 2, buffer 1 to 0, buffer 2 to 2, and buffer 3, page 5, is already at 0. But page 5 is dirty, so it must be written to the data file before its buffer can be reused.</p>
<p>If the query that needs page 4 has to do that write itself, it waits for it. The <em>background writer</em> tries to prevent that: every 200 ms it writes dirty buffers the hand will reach soon, so victims are usually clean.</p>`,
        code: `SHOW bgwriter_delay;  -- 200ms

-- PostgreSQL 16 and later: who wrote buffers out
SELECT backend_type, writes FROM pg_stat_io
WHERE object = 'relation' AND context = 'normal' AND writes > 0;`,
        blocks: [...buffers(EVICTED, [3]), ...file([5, 4]), hand(3, true)],
        links: [load(4), points(4)],
        rows: slotRows(EVICTED, [3]),
      },
      {
        title: 'Big scans use a small ring',
        body: `<p>A sequential scan of a huge table would push every useful page out of the cache, one victim at a time. To avoid that, a scan of a table bigger than a quarter of <code>shared_buffers</code> uses a <em>ring</em>: a small set of buffers, a few hundred kilobytes, that it reuses over and over.</p>
<p>The scan still reads every page, but the pages other queries use stay cached. <code>VACUUM</code> and bulk writes such as <code>COPY</code> use rings of their own.</p>`,
        code: `-- a table larger than shared_buffers / 4 is read through a ring
SELECT count(*) FROM big_log_table;

SELECT pg_size_pretty(pg_relation_size('big_log_table')),
       current_setting('shared_buffers');`,
        blocks: [...buffers(EVICTED, [1, 4]), ...file([0, 1, 2, 3, 4, 5, 6, 7]), hand(3)],
        rows: slotRows(EVICTED, [1, 4]),
      },
      {
        title: 'Two caches, one size to choose',
        body: `<p>A <code>shared read</code> is a read from the operating system, not necessarily from disk: the OS keeps its own cache of file pages, and a recently used page often comes from there. So many pages sit in memory twice.</p>
<p>That is why the docs suggest starting <code>shared_buffers</code> at about 25% of RAM on a dedicated server, and say more than 40% is unlikely to help. The rest of memory serves the OS cache and each query's own work memory.</p>`,
        code: `-- changing it needs a restart
ALTER SYSTEM SET shared_buffers = '4GB';  -- e.g. on a 16 GB server

-- how much of the cache each table uses
SELECT c.relname, count(*) AS buffers
FROM pg_buffercache b JOIN pg_class c ON b.relfilenode = pg_relation_filenode(c.oid)
GROUP BY c.relname ORDER BY buffers DESC LIMIT 5;`,
        blocks: [...buffers(EVICTED), ...file(), hand(3)],
        rows: slotRows(EVICTED),
      },
    ],
  },
  takeaways: [
    'Shared buffers are a fixed array of 8 KB slots, sized by shared_buffers (typically 128 MB by default). Every page a query touches goes through them: a hit if it is there, a read if not.',
    "Each use raises a buffer's usage count, up to 5. When a page is needed and no buffer is free, the clock hand lowers counts as it passes and evicts the first buffer at 0 that no query is using.",
    'Changes happen in the buffer, which becomes dirty. A dirty buffer is written to the data file later: by the background writer, the checkpointer, or a backend that needs the slot.',
    'Large sequential scans and VACUUM reuse a small ring of buffers, so they do not flush the cache. Start shared_buffers at about 25% of RAM on a dedicated server.',
  ],
  further: [
    {
      label: 'Resource consumption: shared_buffers, background writer',
      href: 'https://www.postgresql.org/docs/current/runtime-config-resource.html',
    },
    { label: 'pg_buffercache', href: 'https://www.postgresql.org/docs/current/pgbuffercache.html' },
    {
      label: 'Buffer manager README (source tree)',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/storage/buffer/README',
    },
    {
      label: 'pg_stat_io (PostgreSQL 16 and later)',
      href: 'https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-IO-VIEW',
    },
  ],
};
