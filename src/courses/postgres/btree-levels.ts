import type { Block, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: four floors, one per page on the path to id 4242. Back to front: the root page (level 2),
 * one internal page (level 1), one leaf page (level 0) and the heap page that holds the row.
 * Tile 1 of each index floor is the page itself; the other tiles are a slice of its entries.
 * Each floor sits 3 rows in front of and 1 tile to the right of the one before (the free row keeps
 * each floor's label clear), and the entry that is followed is on tile 2, so every arrow drops onto
 * the next floor without crossing other labels. Keys are rounded so they stay readable.
 */

const FLOOR = {
  root: { x0: 0, y0: 0 },
  inner: { x0: 1, y0: 3 },
  leaf: { x0: 2, y0: 6 },
  heap: { x0: 3, y0: 9 },
};
type FloorName = keyof typeof FLOOR;

const block = (floor: FloorName, id: string, n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(id, n, kind, label, { ...FLOOR[floor], focus });

const rootPage = (focus = false) => block('root', 'root', 1, 'header', 'L2', focus);
const innerPage = (focus = false) => block('inner', 'inner', 1, 'header', 'L1', focus);
const leafPage = (focus = false) => block('leaf', 'leaf', 1, 'header', 'L0', focus);
const heapPage = (focus = false) => block('heap', 'heap', 1, 'header', 'p22', focus);

const rootEntries = (focus = false) =>
  ['−∞', '120K', '240K', '360K'].map((k, i) => block('root', `r${i + 1}`, i + 2, 'key', k, focus && i === 0));
const innerEntries = (focus = false) =>
  ['4001', '4401', '4801', '5201'].map((k, i) => block('inner', `i${i + 1}`, i + 2, 'key', k, focus && i === 0));
const KEYS = ['4242', '4243', '4244', '4245'];
const leafEntries = (focus: string[] = []) =>
  KEYS.map((k, i) => block('leaf', `l${i + 1}`, i + 2, 'key', k, focus.includes(k)));
const heapRows = (focus: string[] = []): Block[] =>
  KEYS.map((k, i) => block('heap', `h${i + 1}`, i + 2, 'live', k, focus.includes(k)));

const points = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });
const leafToHeap = (keys = KEYS) => keys.map((k) => points(`l${KEYS.indexOf(k) + 1}`, `h${KEYS.indexOf(k) + 1}`));

const heapAll = row(['heap ≈ 54,000 pages', 'every row, one by one', '—'], 'warning', 'seq scan');
const leafRow = row(['leaf (L0) ≈ 27,000', 'every id + its ctid', 'heap row'], 'key', 'index');
const innerRow = row(['internal (L1) ≈ 100', 'one entry per leaf page', 'leaf page'], 'key', 'index');
const rootRow = row(['root (L2)', 'one entry per internal page', 'internal'], 'key', 'index');
const heapRow = row(['heap ≈ 54,000 pages', 'rows, as written', '—'], 'live', 'table');

export const lesson: Lesson = {
  slug: 'btree-levels',
  module: 'indexes',
  title: 'How an index finds a row in 3 hops',
  summary:
    'Follow one lookup through a B-tree index on 10 million rows: from the root page, through an internal page, to a leaf page and the row. Three index pages, one heap page.',
  minutes: 9,
  versions: 'PostgreSQL 13 to 18',
  prerequisites: ['What a table really is'],
  scene: {
    floors: [
      { x: FLOOR.root.x0, y: FLOOR.root.y0, cols: 5, rows: 1, numbers: false, label: 'root page · level 2' },
      { x: FLOOR.inner.x0, y: FLOOR.inner.y0, cols: 5, rows: 1, numbers: false, label: 'internal page · level 1' },
      { x: FLOOR.leaf.x0, y: FLOOR.leaf.y0, cols: 5, rows: 1, numbers: false, label: 'leaf page · level 0' },
      { x: FLOOR.heap.x0, y: FLOOR.heap.y0, cols: 5, rows: 1, numbers: false, label: 'orders heap · page 22' },
    ],
    legend: [
      { kind: 'header', label: 'page (its level)' },
      { kind: 'key', label: 'index entry' },
      { kind: 'live', label: 'table row' },
    ],
    inspector: {
      title: 'Pages on the way',
      hint: 'keys, ctids and page counts are rounded examples',
      columns: ['page', 'what it holds or answers', 'next'],
    },
    steps: [
      {
        title: 'Without an index, read every page',
        body: `<p>Take a table of 10 million orders with <code>id</code> values from 1 to 10,000,000. The heap, the table's main file, keeps rows in 8 KB pages in the order they were written. Nothing in it says which page holds id 4242.</p>
<p>So without an index, <code>WHERE id = 4242</code> runs a <em>sequential scan</em>: PostgreSQL reads every page of the table and checks every row. Here that is tens of thousands of pages to return one row.</p>`,
        code: `CREATE TABLE orders (id int, customer_id int, total numeric);
INSERT INTO orders
SELECT g, g % 5000, 10 FROM generate_series(1, 10000000) g;

EXPLAIN SELECT * FROM orders WHERE id = 4242;
-- Seq Scan on orders (often a Parallel Seq Scan)`,
        blocks: [heapPage(true), ...heapRows()],
        rows: [heapAll],
      },
      {
        title: 'The leaf level: every key, sorted',
        body: `<p>Adding a primary key builds a B-tree index. Its bottom level is made of <em>leaf pages</em>: 8 KB pages that hold every <code>id</code> in sorted order, each next to the ctid of its row (the row's heap page and slot).</p>
<p>One leaf page holds about 370 integer keys, so 10 million keys fill about 27,000 leaf pages. They are sorted, but finding the right page among 27,000 is still a search.</p>`,
        code: `ALTER TABLE orders ADD PRIMARY KEY (id);  -- builds orders_pkey

CREATE EXTENSION pageinspect;
SELECT itemoffset, ctid, data
FROM bt_page_items('orders_pkey', 1) LIMIT 3;
-- the first leaf page: item 1 is its high key, then id 1, 2 ... with their ctids`,
        blocks: [leafPage(true), ...leafEntries(KEYS), heapPage(), ...heapRows()],
        links: leafToHeap(),
        rows: [leafRow, heapRow],
      },
      {
        title: 'One level up: a signpost per page',
        body: `<p>Above the leaves sit <em>internal pages</em>. An internal page holds one entry per page below it: the lowest key that page can hold, and the page's number, called a downlink.</p>
<p>To find 4242, PostgreSQL reads an internal page, picks the last entry not bigger than 4242, here 4001, and follows its downlink to the one leaf page that can contain 4242. An internal page holds a few hundred entries, so about 100 of them cover all 27,000 leaves.</p>`,
        code: `SELECT type, count(*)
FROM generate_series(1, pg_relation_size('orders_pkey') / 8192 - 1) AS blk,
     bt_page_stats('orders_pkey', blk::int)
GROUP BY type;  -- l: about 27,000 leaves, i: about 100 internal, r: 1 root`,
        blocks: [innerPage(true), ...innerEntries(true), leafPage(), ...leafEntries(), heapPage(), ...heapRows()],
        links: [points('i1', 'leaf'), ...leafToHeap()],
        rows: [innerRow, leafRow, heapRow],
      },
      {
        title: 'The root: one page at the top',
        body: `<p>The 100 internal pages need a signpost of their own: the <em>root page</em>, with one entry per internal page. This index has three levels. The root is level 2, the internal pages level 1, the leaves level 0.</p>
<p>The first entry on the root and on every internal page has no key. It stands for minus infinity: everything smaller than the second entry goes that way. Page 0 of the index file, the metapage, records which page is the root.</p>`,
        code: `SELECT root, level FROM bt_metap('orders_pkey');
-- level 2: the root is two levels above the leaves`,
        blocks: [
          rootPage(true),
          ...rootEntries(true),
          innerPage(),
          ...innerEntries(),
          leafPage(),
          ...leafEntries(),
          heapPage(),
          ...heapRows(),
        ],
        links: [points('r1', 'inner'), points('i1', 'leaf'), ...leafToHeap()],
        rows: [rootRow, innerRow, leafRow, heapRow],
      },
      {
        title: 'Finding 4242 in three hops',
        body: `<p>Now follow <code>WHERE id = 4242</code>. The root says 4242 is below 120K, so take the first entry. The internal page says 4242 lies between 4001 and 4401, so take the 4001 downlink. The leaf page holds 4242 and its ctid, (22,172).</p>
<p>Each hop reads one 8 KB page and does a binary search inside it, about ten comparisons. Three pages out of more than 27,000 in the index.</p>`,
        code: `-- hop 1: root page        4242 < 120K          → internal page
-- hop 2: internal page    4001 ≤ 4242 < 4401   → leaf page
-- hop 3: leaf page        4242                 → ctid (22,172)`,
        ask: {
          kind: 'choose',
          prompt:
            'PostgreSQL looks for <code>id = 4242</code> and reads the root page. Its entries are −∞, 120K, 240K and 360K. Which entry does it follow?',
          options: [
            'The first entry, because 4242 is smaller than 120K',
            'The second entry, 120K, because it is the nearest key',
            'Every entry, one by one, until it finds 4242',
          ],
          answer: 0,
          explain:
            'The first entry stands for minus infinity: every key smaller than the second entry, 120K, goes that way.',
        },
        blocks: [
          rootPage(),
          ...rootEntries(true),
          innerPage(),
          ...innerEntries(true),
          leafPage(),
          ...leafEntries(['4242']),
          heapPage(),
          ...heapRows(),
        ],
        links: [points('r1', 'inner'), points('i1', 'leaf')],
        rows: [
          row(['hop 1 · root', '4242 < 120K: 1st entry', 'internal'], 'key', 'read'),
          row(['hop 2 · internal', '4001 ≤ 4242 < 4401', 'leaf page'], 'key', 'read'),
          row(['hop 3 · leaf', '4242 found', '(22,172)'], 'key', 'read'),
        ],
      },
      {
        title: 'Then one heap page',
        body: `<p>The ctid points at line pointer 172 on heap page 22, so PostgreSQL reads that one page and returns the row. This is an <em>index scan</em>: three index pages, then one heap page.</p>
<p><code>EXPLAIN (ANALYZE, BUFFERS)</code> shows it: about 4 pages read instead of the tens of thousands a sequential scan needs. The first run in a new session can show a few more while PostgreSQL loads the metapage.</p>`,
        code: `EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE id = 4242;
-- Index Scan using orders_pkey on orders
--   Index Cond: (id = 4242)
--   Buffers: shared hit=4`,
        ask: {
          kind: 'pick',
          prompt: 'The leaf entry for 4242 holds the ctid (22,172). Which block is the table row that ctid points to?',
          answer: 'h1',
          explain:
            'A ctid is the address of a row: here line pointer 172 on heap page 22, so PostgreSQL reads the row from the heap page, not from the index.',
        },
        blocks: [
          rootPage(),
          ...rootEntries(true),
          innerPage(),
          ...innerEntries(true),
          leafPage(),
          ...leafEntries(['4242']),
          heapPage(),
          ...heapRows(['4242']),
        ],
        links: [points('r1', 'inner'), points('i1', 'leaf'), ...leafToHeap(['4242'])],
        rows: [
          row(['hop 1 · root', '4242 < 120K: 1st entry', 'internal'], 'key', 'read'),
          row(['hop 2 · internal', '4001 ≤ 4242 < 4401', 'leaf page'], 'key', 'read'),
          row(['hop 3 · leaf', '4242 found', '(22,172)'], 'key', 'read'),
          row(['heap page 22', 'line pointer 172', 'the row'], 'live', 'read'),
        ],
      },
      {
        title: 'Why the tree stays short',
        body: `<p>Each level multiplies the reach by a few hundred. The root leads to up to about 300 internal pages, each of those to about 300 leaf pages, each holding about 370 keys. With integer keys, three levels hold roughly 30 million keys; a fourth level reaches billions.</p>
<p>So the cost of finding one row grows with the number of levels, not the number of rows. A table 100 times bigger costs one more hop.</p>`,
        code: `SELECT level + 1 AS levels FROM bt_metap('orders_pkey');  -- 3
SELECT pg_size_pretty(pg_relation_size('orders_pkey'));   -- about 214 MB`,
        blocks: [
          rootPage(),
          ...rootEntries(),
          innerPage(),
          ...innerEntries(),
          leafPage(),
          ...leafEntries(),
          heapPage(),
          ...heapRows(),
        ],
        links: [points('r1', 'inner'), points('i1', 'leaf'), ...leafToHeap()],
        rows: [rootRow, innerRow, leafRow, heapRow],
      },
      {
        title: 'Ranges walk along the leaves',
        body: `<p>Each leaf page is linked to its neighbours on both sides. For <code>WHERE id BETWEEN 4242 AND 4245</code>, PostgreSQL descends once to the first key, 4242, then reads to the right along the leaf level until it passes 4245. When a leaf page ends, it follows the link to the next one.</p>
<p>That is why one B-tree serves <code>&lt;</code>, <code>&gt;</code>, <code>BETWEEN</code> and <code>ORDER BY</code>, not only <code>=</code>.</p>`,
        code: `EXPLAIN SELECT * FROM orders
WHERE id BETWEEN 4242 AND 4245;
-- Index Scan using orders_pkey on orders
--   Index Cond: ((id >= 4242) AND (id <= 4245))`,
        blocks: [
          rootPage(),
          ...rootEntries(true),
          innerPage(),
          ...innerEntries(true),
          leafPage(),
          ...leafEntries(KEYS),
          heapPage(),
          ...heapRows(KEYS),
        ],
        links: [points('r1', 'inner'), points('i1', 'leaf'), ...leafToHeap()],
        rows: [
          row(['root, internal', 'one descent to 4242', 'leaf page'], 'key', 'read'),
          row(['leaf page', '4242 … 4245, then stop', '4 ctids'], 'key', 'read'),
          row(['heap page 22', 'the 4 rows', '—'], 'live', 'read'),
        ],
      },
    ],
  },
  takeaways: [
    'A B-tree is a stack of 8 KB pages. Leaf pages hold every key with its ctid, in order; internal pages and the root hold one entry per page below them.',
    'A lookup reads one page per level, then the heap page: about 4 pages for 10 million rows.',
    'Each level multiplies the reach by a few hundred: three levels hold about 30 million integer keys, four levels billions.',
    'Leaf pages are linked side by side, so ranges and ORDER BY read along them after a single descent.',
  ],
  further: [
    {
      label: 'B-Tree indexes: implementation',
      href: 'https://www.postgresql.org/docs/current/btree.html#BTREE-IMPLEMENTATION',
    },
    {
      label: 'pageinspect: bt_metap, bt_page_stats, bt_page_items',
      href: 'https://www.postgresql.org/docs/current/pageinspect.html',
    },
    {
      label: 'nbtree README (source tree)',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/access/nbtree/README',
    },
    { label: 'Using EXPLAIN', href: 'https://www.postgresql.org/docs/current/using-explain.html' },
  ],
};
