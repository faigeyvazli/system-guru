import type { Block, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: three floors, back to front.
 *   index  – 5 of the 200 entries for customer_id = 42
 *   map    – the all-visible bit of the heap page each entry points at (flat, so it hides nothing)
 *   heap   – those heap pages (ids 42, 5042, 10042, 15042, 20042)
 * The map sits between the two, so "check the bit" arrows are short and only heap fetches reach the front.
 * Tile n on every floor belongs to the same row, so the three floors read as columns.
 * ctids assume 185 rows per heap page, which is what this table gets in practice.
 */

const IDX_Y = 0;
const VM_Y = 2;
const HEAP_Y = 5;

const PAGES = ['p0', 'p27', 'p54', 'p81', 'p108'];
const CTIDS = ['(0,42)', '(27,47)', '(54,52)', '(81,57)', '(108,62)'];
const DELETED = 3; // id 10042 on heap page 54

type Bits = (0 | 1)[];

const entries = (opts: { focus?: number[]; skip?: number; prefix?: string } = {}) =>
  [1, 2, 3, 4, 5]
    .filter((n) => n !== opts.skip)
    .map((n) => tup(`${opts.prefix ?? 'e'}${n}`, n, 'key', '42', { y0: IDX_Y, focus: opts.focus?.includes(n) }));
const heap = (opts: { changed?: number; focus?: number[] } = {}) =>
  PAGES.map((p, i) =>
    tup(`p${i + 1}`, i + 1, opts.changed === i + 1 ? 'new' : 'live', p, {
      y0: HEAP_Y,
      focus: opts.focus?.includes(i + 1),
    }),
  );
const bits = (b: Bits, focus?: number): Block[] =>
  b.map((on, i) => ({
    ...tup(`v${i + 1}`, i + 1, on ? 'redirect' : 'neutral', String(on), { y0: VM_Y, focus: focus === i + 1 }),
    h: 0.1,
  }));

const fetch = (ns: number[], prefix = 'e'): Link[] =>
  ns.map((n) => ({ id: `f${n}`, from: `${prefix}${n}`, to: `p${n}`, kind: 'points' }));
const check = (ns: number[], prefix = 'e'): Link[] =>
  ns.map((n) => ({ id: `c${n}`, from: `${prefix}${n}`, to: `v${n}`, kind: 'sees' }));

const ALL = [1, 2, 3, 4, 5];
const NONE: Bits = [0, 0, 0, 0, 0];
const SET: Bits = [1, 1, 1, 1, 1];
const ONE_CLEAR: Bits = [1, 1, 0, 1, 1];

const rowsFor = (b: Bits, visits: number[], skip?: number) =>
  ALL.filter((n) => n !== skip).map((n) =>
    row(
      [`42 → ${CTIDS[n - 1]}`, PAGES[n - 1], String(b[n - 1]), visits.includes(n) ? 'yes' : 'no'],
      visits.includes(n) ? 'warning' : 'live',
      visits.includes(n) ? 'heap fetch' : 'index only',
    ),
  );

export const lesson: Lesson = {
  slug: 'index-only-scans',
  module: 'indexes',
  title: 'Answering from the index alone',
  summary:
    'An index does not know which rows you are allowed to see. Watch PostgreSQL use a tiny bitmap, the visibility map, to skip the table anyway, and see one write switch that off. This is the index-only scan.',
  minutes: 8,
  versions: 'PostgreSQL 13 to 18',
  prerequisites: ['Why UPDATE writes a new row', 'Who cleans up old rows', 'How an index finds a row in 3 hops'],
  scene: {
    floors: [
      { x: 0, y: IDX_Y, cols: 5, rows: 1, numbers: false, label: 'index · 5 of 200 entries' },
      { x: 0, y: VM_Y, cols: 5, rows: 1, numbers: false, label: 'visibility map · all-visible' },
      { x: 0, y: HEAP_Y, cols: 5, rows: 1, numbers: false, label: 'sales heap · their pages' },
    ],
    legend: [
      { kind: 'key', label: 'index entry' },
      { kind: 'live', label: 'heap page' },
      { kind: 'new', label: 'changed since VACUUM' },
      { kind: 'redirect', label: 'bit 1: all-visible' },
      { kind: 'neutral', label: 'bit 0' },
    ],
    inspector: {
      title: 'customer_id = 42',
      hint: '5 of the 200 matching entries',
      columns: ['entry → ctid', 'heap page', 'all-visible', 'visit heap?'],
    },
    steps: [
      {
        title: 'The index cannot tell who sees a row',
        body: `<p>An index entry holds a key and a ctid, nothing else. It has no xmin or xmax, so it cannot say whether its row is visible to your transaction. Only the row in the heap can.</p>
<p>So to count customer 42's orders, PostgreSQL finds 200 entries in the index, then visits each row's heap page to check it. The plan reports these visits as <em>Heap Fetches</em>: 200. The stage shows 5 of them.</p>`,
        code: `CREATE TABLE sales (id int, customer_id int, total numeric)
  WITH (autovacuum_enabled = off);  -- we run VACUUM by hand
INSERT INTO sales
SELECT g, g % 5000, 10 FROM generate_series(1, 1000000) g;
CREATE INDEX sales_customer_idx ON sales (customer_id);
ANALYZE sales;

SET enable_bitmapscan = off;
EXPLAIN (ANALYZE) SELECT count(*) FROM sales WHERE customer_id = 42;
-- Index Only Scan using sales_customer_idx ... Heap Fetches: 200`,
        blocks: [...entries(), ...heap({ focus: ALL }), ...bits(NONE)],
        links: fetch(ALL),
        rows: rowsFor(NONE, ALL),
      },
      {
        title: 'The visibility map: a bit per page',
        body: `<p>Next to every table, VACUUM keeps a <em>visibility map</em>: two bits per heap page. The all-visible bit says every row on that page is visible to every transaction, now and later. The other bit, all-frozen, serves freezing.</p>
<p>The map is tiny. One 8 KB map page covers about 32,000 heap pages, about 250 MB of table. Here VACUUM has just set the bit on all five pages.</p>`,
        code: `VACUUM sales;

CREATE EXTENSION pg_visibility;
SELECT all_visible FROM pg_visibility_map('sales', 54);  -- t`,
        blocks: [...entries(), ...heap(), ...bits(SET)],
        rows: ALL.map((n) => row([`42 → ${CTIDS[n - 1]}`, PAGES[n - 1], '1', '—'], 'live', 'all-visible')),
      },
      {
        title: 'Index-only scan skips the heap',
        body: `<p>An <em>index-only scan</em> uses the map. For each entry it checks the bit of the entry's heap page. Bit set: the row is visible to everyone, and the index already holds <code>customer_id</code>, so the heap is skipped. Bit clear: visit the heap as before.</p>
<p>Now all 200 pages are all-visible, so the count reads only index pages and one map page.</p>`,
        code: `EXPLAIN (ANALYZE) SELECT count(*) FROM sales WHERE customer_id = 42;
-- Index Only Scan using sales_customer_idx ... Heap Fetches: 0`,
        ask: {
          kind: 'choose',
          prompt:
            'VACUUM has set the all-visible bit on all five heap pages. How does an index-only scan treat each entry now?',
          options: [
            "It checks the bit of the entry's heap page and skips the heap when the bit is set",
            'It visits the heap page anyway, to read xmin and xmax',
            'It reads xmin and xmax from the index entry itself',
          ],
          answer: 0,
          explain:
            'A set bit says every row on that page is visible to everyone, and the index already holds the column, so the heap visit is not needed.',
        },
        blocks: [...entries({ focus: ALL }), ...heap(), ...bits(SET)],
        links: check(ALL),
        rows: rowsFor(SET, []),
      },
      {
        title: 'A write clears one bit',
        body: `<p>Delete one of customer 42's orders. The DELETE sets the row's xmax on page 54 and clears that page's all-visible bit, because transactions no longer all agree on what it holds. The index entry stays until VACUUM removes it.</p>
<p>The next index-only scan visits page 54, finds the row deleted, and skips it: Heap Fetches 1. Any INSERT, UPDATE or DELETE clears the bit of each page it writes to.</p>`,
        code: `DELETE FROM sales WHERE id = 10042;

EXPLAIN (ANALYZE) SELECT count(*) FROM sales WHERE customer_id = 42;
-- Index Only Scan ... Heap Fetches: 1   (count = 199)`,
        ask: {
          kind: 'choose',
          prompt:
            "A DELETE removes an order whose row is on heap page 54. What happens to that page's all-visible bit?",
          options: [
            'The DELETE clears it at once',
            'It stays set until the next VACUUM',
            'It stays set, because the index entry is still there',
          ],
          answer: 0,
          explain:
            'Any write to a page clears its all-visible bit, because its rows may no longer be visible to everyone; VACUUM sets it again later.',
        },
        blocks: [
          ...entries({ focus: [DELETED] }),
          ...heap({ changed: DELETED, focus: [DELETED] }),
          ...bits(ONE_CLEAR, DELETED),
        ],
        links: [...check(ALL), ...fetch([DELETED])],
        rows: rowsFor(ONE_CLEAR, [DELETED]),
      },
      {
        title: 'VACUUM sets it again',
        body: `<p>VACUUM removes the dead row and its index entry, then looks at page 54 again. Every row left on it is visible to everyone, so it sets the bit. Heap Fetches is back to 0. Since PostgreSQL 14, a plain VACUUM may skip the index when only a few rows died; <code>INDEX_CLEANUP ON</code> makes it do the work.</p>
<p>Autovacuum runs VACUUM on its own, since PostgreSQL 13 also after many inserts. This table has autovacuum off, so we run it by hand.</p>`,
        code: `VACUUM (INDEX_CLEANUP ON) sales;

EXPLAIN (ANALYZE) SELECT count(*) FROM sales WHERE customer_id = 42;
-- Index Only Scan ... Heap Fetches: 0`,
        blocks: [...entries({ skip: DELETED }), ...heap(), ...bits(SET, DELETED)],
        rows: rowsFor(SET, [], DELETED),
      },
      {
        title: 'Put the other columns in the index',
        body: `<p>An index-only scan works only when the index holds every column the query uses. <code>sum(total)</code> needs <code>total</code>, which this index lacks, so PostgreSQL has to read the heap for every row.</p>
<p><code>INCLUDE</code> stores extra columns in the leaf entries without making them part of the key. The new index carries <code>total</code> beside <code>customer_id</code>, so the sum is answered from the index too.</p>`,
        code: `CREATE INDEX sales_customer_total_idx
  ON sales (customer_id) INCLUDE (total);

EXPLAIN (ANALYZE) SELECT sum(total) FROM sales WHERE customer_id = 42;
-- Index Only Scan using sales_customer_total_idx ... Heap Fetches: 0`,
        blocks: [...entries({ skip: DELETED, prefix: 'n', focus: ALL }), ...heap(), ...bits(SET)],
        links: check([1, 2, 4, 5], 'n'),
        rows: rowsFor(SET, [], DELETED),
      },
      {
        title: 'Watch Heap Fetches',
        body: `<p>An index-only scan is only as good as the map. On a table where most pages change between vacuums, most bits are clear, and the scan visits the heap almost as often as a plain index scan.</p>
<p>So read Heap Fetches in <code>EXPLAIN ANALYZE</code>. A high number under an index-only scan means VACUUM is not keeping up with that table: make autovacuum run on it more often.</p>`,
        code: `SELECT relpages, relallvisible
FROM pg_class WHERE relname = 'sales';
-- relallvisible: all-visible pages, as of the last VACUUM or ANALYZE

ALTER TABLE sales SET (autovacuum_enabled = on,
                       autovacuum_vacuum_scale_factor = 0.02);`,
        blocks: [...entries({ skip: DELETED, prefix: 'n' }), ...heap(), ...bits(SET)],
        rows: rowsFor(SET, [], DELETED),
      },
    ],
  },
  takeaways: [
    'Index entries carry no visibility information; normally every match is checked in the heap.',
    'The visibility map holds an all-visible bit per heap page. VACUUM sets it; any write to the page clears it.',
    'An index-only scan skips the heap for entries on all-visible pages, if the index holds every column the query needs (use INCLUDE for the rest).',
    'Heap Fetches in EXPLAIN ANALYZE tells you how often it still went to the heap.',
  ],
  further: [
    {
      label: 'Index-only scans and covering indexes',
      href: 'https://www.postgresql.org/docs/current/indexes-index-only-scans.html',
    },
    { label: 'Visibility map', href: 'https://www.postgresql.org/docs/current/storage-vm.html' },
    { label: 'pg_visibility', href: 'https://www.postgresql.org/docs/current/pgvisibility.html' },
    { label: 'Autovacuum settings', href: 'https://www.postgresql.org/docs/current/runtime-config-vacuum.html' },
  ],
};
