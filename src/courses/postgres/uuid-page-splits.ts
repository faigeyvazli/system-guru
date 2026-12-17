import type { Block, Link } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: two floors of leaf pages, each tile one page, in file order.
 * Back: an index on random (v4) UUIDs. Front: an index on a growing bigint key. The split arrow
 * then arcs over empty space behind the stage instead of across the other index.
 * A block's height shows how full the page is (label = percent). A page created by a split
 * is amber; the arrow from a split page shows where its right neighbour now sits in the file.
 */

const RND_Y = 0;
const SEQ_Y = 3;

const page = (
  id: string,
  n: number,
  y0: number,
  fill: number,
  opts: { focus?: boolean; fresh?: boolean } = {},
): Block => ({
  id,
  x: n - 1 + 0.14,
  y: y0 + 0.14,
  w: 0.72,
  d: 0.72,
  h: 0.1 + (fill / 100) * 0.8,
  kind: opts.fresh ? 'new' : 'key',
  label: fill === 0 ? '<1%' : `${fill}%`,
  focus: opts.focus ?? false,
});

const seq = (fills: number[], opts: { focus?: number; fresh?: number } = {}) =>
  fills.map((f, i) => page(`s${i + 1}`, i + 1, SEQ_Y, f, { focus: opts.focus === i + 1, fresh: opts.fresh === i + 1 }));
const rnd = (fills: number[], opts: { focus?: number[]; fresh?: number } = {}) =>
  fills.map((f, i) =>
    page(`u${i + 1}`, i + 1, RND_Y, f, { focus: opts.focus?.includes(i + 1), fresh: opts.fresh === i + 1 }),
  );

const sibling: Link = { id: 'u1-u6', from: 'u1', to: 'u6', kind: 'ctid' };

const SEQ_FULL = [90, 90, 90, 100];
const SEQ_SPLIT = [90, 90, 90, 90, 10];
const RND_BEFORE = [100, 74, 81, 62, 92];
const RND_AFTER = [50, 74, 81, 62, 92, 51];

/** The same pages with fillfactor = 100: a right-edge split leaves the old page full and the new key alone. */
const SEQ_FULL_100 = [100, 100, 100, 100];
const SEQ_SPLIT_100 = [100, 100, 100, 100, 0];
/** After REINDEX at fillfactor 100: the six pages' keys packed into five, in key order. */
const RND_PACKED_100 = [100, 100, 100, 100, 10];

const cols = (index: string, pages: string, fill: string, last: string) => [index, pages, fill, last];

/** Steps 1, 3 and 6 say the same under both fill factors; only the bigint pages and the table differ. */
const rightEdge = {
  title: 'New ids go to the right edge',
  body: `<p>The first table gets its key from a <code>bigint</code> identity: each new id is bigger than every id before it. In the index's bottom level, the leaf pages, the biggest key always belongs at the far right. So every insert lands on the rightmost leaf page.</p>
<p>Here each block is one leaf page, and its height shows how full it is. The rightmost page has just reached 100%.</p>`,
};
const randomKeys = {
  title: 'Random UUIDs land anywhere',
  body: `<p>The second table uses <code>gen_random_uuid()</code>, a version 4 UUID made of 122 random bits. A new key is as likely to sort before the existing keys as after them, so each insert lands on a random leaf page.</p>
<p>A UUID is also 16 bytes against 8 for a <code>bigint</code>, so fewer keys fit on a page: about 290 on a full page instead of about 400.</p>`,
};
const differentPage = {
  title: 'Every insert touches a different page',
  body: `<p>With a bigint key, inserts keep writing the same rightmost page, which stays in memory. With random keys, each insert needs a different leaf page. Once the index is bigger than memory, many inserts must first read a page from disk.</p>
<p>There is a second cost. PostgreSQL records every change in the <em>WAL</em>, its journal of changes. After each checkpoint, the first change to a page records a copy of the whole page, up to 8 KB (with the default <code>full_page_writes = on</code>). Random inserts touch far more pages, so they write far more WAL.</p>`,
  code: `CHECKPOINT;
EXPLAIN (ANALYZE, WAL)
INSERT INTO orders_uuid (note)
SELECT 'x' FROM generate_series(1, 100000);
-- WAL: records=… fpi=… bytes=…   (fpi = full page images)`,
};

export const lesson: Lesson = {
  slug: 'uuid-page-splits',
  module: 'indexes',
  title: 'Why random UUIDs make indexes slow',
  summary:
    'Watch two B-tree indexes take the same inserts: one on a growing number, one on random UUIDs. One fills its pages neatly at the right edge; the other splits pages all over. This is about page splits and fill factor.',
  minutes: 8,
  versions: 'PostgreSQL 13 to 18 (uuidv7() needs 18)',
  prerequisites: ['How an index finds a row in 3 hops'],
  scene: {
    floors: [
      { x: 0, y: RND_Y, cols: 6, rows: 1, numbers: false, label: 'uuid v4 key · leaf pages, file order' },
      { x: 0, y: SEQ_Y, cols: 6, rows: 1, numbers: false, label: 'bigint key · leaf pages, file order' },
    ],
    legend: [
      { kind: 'key', label: 'leaf page (height = how full)' },
      { kind: 'new', label: 'page made by a split' },
    ],
    inspector: {
      title: 'The two indexes',
      hint: 'page counts are drawn small; real indexes have thousands',
      columns: ['index', 'pages', 'avg fill', 'last insert went to'],
    },
    whatIf: {
      label: 'fillfactor',
      options: ['90', '100'],
      steps: {
        1: {
          ...rightEdge,
          code: `CREATE TABLE orders_seq (
  id bigint GENERATED ALWAYS AS IDENTITY
    PRIMARY KEY WITH (fillfactor = 100),
  note text
);
INSERT INTO orders_seq (note)
SELECT 'x' FROM generate_series(1, 1000000);`,
          blocks: seq(SEQ_FULL_100, { focus: 4 }),
          rows: [row(cols('orders_seq_pkey', '4', '100%', 'rightmost, now full'), 'key', 'bigint')],
        },
        2: {
          title: 'A full page splits, keeping 100%',
          body: `<p>The next id does not fit, so PostgreSQL splits the page and adds a new page to its right. Because the insert came at the right edge, it leaves the old page as full as the index's <em>fill factor</em> allows: the percentage of each page it fills before it starts a new one.</p>
<p>This index was made with <code>fillfactor = 100</code> instead of the default 90. So the old page stays completely full, and the new page starts almost empty. Every page except the last ends up full.</p>`,
          code: `CREATE EXTENSION pgstattuple;
SELECT leaf_pages, avg_leaf_density
FROM pgstatindex('orders_seq_pkey');  -- avg_leaf_density close to 100`,
          blocks: seq(SEQ_SPLIT_100, { fresh: 5, focus: 5 }),
          rows: [row(cols('orders_seq_pkey', '5', '≈ 80%', 'new rightmost page'), 'key', 'bigint')],
        },
        3: {
          ...randomKeys,
          code: `CREATE TABLE orders_uuid (
  id uuid DEFAULT gen_random_uuid()
    PRIMARY KEY WITH (fillfactor = 100),
  note text
);
INSERT INTO orders_uuid (note)
SELECT 'x' FROM generate_series(1, 1000000);`,
          blocks: [...seq(SEQ_SPLIT_100), ...rnd(RND_BEFORE, { focus: [3] })],
          rows: [
            row(cols('orders_seq_pkey', '5', '≈ 80%', 'rightmost page'), 'key', 'bigint'),
            row(cols('orders_uuid_pkey', '5', '≈ 82%', 'a random page'), 'key', 'uuid v4'),
          ],
        },
        4: {
          title: 'A split in the middle ignores the fill factor',
          body: `<p>The next UUID belongs on the first page, which is full. A fill factor of 100 changes nothing here. In a one-column index like this, PostgreSQL uses the fill factor only when it builds an index and when a page splits at the right edge. In the middle it cannot tell where later keys will go, so it still moves about half of the keys to a new page.</p>
<p>Both pages end up about half full, just as with 90. The new page usually goes at the end of the file, though in key order it follows page 1; the arrow shows that jump.</p>`,
          code: `SELECT relname, reloptions
FROM pg_class WHERE relname = 'orders_uuid_pkey';
--  orders_uuid_pkey | {fillfactor=100}`,
          blocks: [...seq(SEQ_SPLIT_100), ...rnd(RND_AFTER, { focus: [1, 6], fresh: 6 })],
          links: [sibling],
          rows: [
            row(cols('orders_seq_pkey', '5', '≈ 80%', 'rightmost page'), 'key', 'bigint'),
            row(cols('orders_uuid_pkey', '6', '≈ 68%', 'page 1, which split'), 'key', 'uuid v4'),
          ],
        },
        5: {
          title: 'Full pages make a smaller index, until rows change',
          body: `<p>After many random inserts the UUID index still averages near 70%, as with 90. The bigint index now keeps its pages close to 100% full instead of 90%, so it needs about 10% fewer pages, and the UUID index is about twice its size.</p>
<p>The price comes later. A full page has no room for an entry in the middle, and an <code>UPDATE</code> that moves a row to another table page adds one. Unless entries for dead row versions can be cleared first, that page splits. The docs advise 100 only for a table that will not change.</p>`,
          code: `SELECT avg_leaf_density FROM pgstatindex('orders_seq_pkey');   -- close to 100
SELECT avg_leaf_density FROM pgstatindex('orders_uuid_pkey');  -- about 70

SELECT pg_size_pretty(pg_relation_size('orders_seq_pkey')),
       pg_size_pretty(pg_relation_size('orders_uuid_pkey'));`,
          blocks: [...seq(SEQ_SPLIT_100), ...rnd(RND_AFTER)],
          links: [sibling],
          rows: [
            row(cols('orders_seq_pkey', '5', '≈ 100%', 'rightmost page'), 'key', 'bigint'),
            row(cols('orders_uuid_pkey', '6', '≈ 70%', 'anywhere'), 'key', 'uuid v4'),
          ],
        },
        6: {
          ...differentPage,
          blocks: [...seq(SEQ_SPLIT_100, { focus: 5 }), ...rnd(RND_AFTER, { focus: [2, 4, 6] })],
          links: [sibling],
          rows: [
            row(cols('orders_seq_pkey', '5', '≈ 100%', 'the same page'), 'key', 'bigint'),
            row(cols('orders_uuid_pkey', '6', '≈ 70%', 'a different page'), 'warning', 'uuid v4'),
          ],
        },
        7: {
          title: 'A packed index splits again at once',
          body: `<p>The fix is still a key that grows: a <code>bigint</code> identity, or <code>uuidv7()</code> in PostgreSQL 18. Packing the UUID index does not help. <code>REINDEX</code> rebuilds it in key order with every leaf page full, so the next random insert into almost any page finds no room and splits it.</p>
<p>At 90, each rebuilt page keeps room for about 30 more keys before it splits. At 100, even a few inserts or updates can set off a flood of page splits.</p>`,
          code: `REINDEX INDEX CONCURRENTLY orders_uuid_pkey;
SELECT avg_leaf_density FROM pgstatindex('orders_uuid_pkey');  -- close to 100`,
          blocks: [...seq(SEQ_SPLIT_100), ...rnd(RND_PACKED_100, { focus: [1, 2, 3, 4, 5] })],
          rows: [
            row(cols('orders_seq_pkey', '5', '≈ 100%', 'rightmost page'), 'key', 'bigint'),
            row(cols('orders_uuid_pkey', '5', '≈ 100%', 'any page, which splits'), 'warning', 'uuid v4'),
          ],
        },
      },
    },
    steps: [
      {
        ...rightEdge,
        code: `CREATE TABLE orders_seq (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  note text
);
INSERT INTO orders_seq (note)
SELECT 'x' FROM generate_series(1, 1000000);`,
        blocks: seq(SEQ_FULL, { focus: 4 }),
        rows: [row(cols('orders_seq_pkey', '4', '≈ 92%', 'rightmost, now full'), 'key', 'bigint')],
      },
      {
        title: 'A full page splits, keeping 90%',
        body: `<p>The next id does not fit, so PostgreSQL splits the page: it adds a new page to its right and moves some keys there. Because the insert came at the right edge, it leaves the old page 90% full and starts the new one nearly empty.</p>
<p>That 90% is the index's <em>fill factor</em>, 90 by default for B-trees. With a growing key, every page except the last stays 90% full, and the pages sit in the file in key order.</p>`,
        code: `CREATE EXTENSION pgstattuple;
SELECT leaf_pages, avg_leaf_density
FROM pgstatindex('orders_seq_pkey');  -- avg_leaf_density about 90`,
        ask: {
          kind: 'choose',
          prompt:
            'The rightmost leaf page of the bigint index is full and the next id arrives. What does PostgreSQL do?',
          options: [
            'It splits the page, leaving the old page about 90% full and the new page nearly empty',
            'It splits the page in half, so both pages are about 50% full',
            'It puts the new key on an older page that has free space',
          ],
          answer: 0,
          explain:
            'The insert came at the right edge, so PostgreSQL leaves the old page at the fill factor, 90% by default, and starts the new page nearly empty.',
        },
        blocks: seq(SEQ_SPLIT, { fresh: 5, focus: 5 }),
        rows: [row(cols('orders_seq_pkey', '5', '≈ 74%', 'new rightmost page'), 'key', 'bigint')],
      },
      {
        ...randomKeys,
        code: `CREATE TABLE orders_uuid (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  note text
);
INSERT INTO orders_uuid (note)
SELECT 'x' FROM generate_series(1, 1000000);`,
        blocks: [...seq(SEQ_SPLIT), ...rnd(RND_BEFORE, { focus: [3] })],
        rows: [
          row(cols('orders_seq_pkey', '5', '≈ 74%', 'rightmost page'), 'key', 'bigint'),
          row(cols('orders_uuid_pkey', '5', '≈ 82%', 'a random page'), 'key', 'uuid v4'),
        ],
      },
      {
        title: 'A page in the middle splits in half',
        body: `<p>The next UUID belongs on the first page, which is full. In the middle of the index, PostgreSQL cannot tell where later keys will go, so it moves about half of the keys to a new page. Both pages end up about half full.</p>
<p>The new page usually goes at the end of the index file, while in key order it comes right after the page it split from. The arrow shows that link jumping across the file.</p>`,
        code: `SELECT leaf_pages, leaf_fragmentation
FROM pgstatindex('orders_uuid_pkey');
-- leaf_fragmentation: how often the next page in key order
-- sits earlier in the file`,
        ask: {
          kind: 'choose',
          prompt:
            'The next random UUID belongs on a leaf page in the middle of the UUID index, and that page is full. How does PostgreSQL split it?',
          options: [
            'It moves about half of the keys to a new page, so both pages are about half full',
            'It leaves the old page 90% full and starts a nearly empty new page',
            'It chains an overflow page to the full page and keeps all keys in place',
          ],
          answer: 0,
          explain:
            'In the middle of the index PostgreSQL cannot tell where later keys will go, so it splits the page about half and half.',
        },
        blocks: [...seq(SEQ_SPLIT), ...rnd(RND_AFTER, { focus: [1, 6], fresh: 6 })],
        links: [sibling],
        rows: [
          row(cols('orders_seq_pkey', '5', '≈ 74%', 'rightmost page'), 'key', 'bigint'),
          row(cols('orders_uuid_pkey', '6', '≈ 68%', 'page 1, which split'), 'key', 'uuid v4'),
        ],
      },
      {
        title: 'Pages settle about 70% full',
        body: `<p>After many random inserts, pages sit anywhere between half full and full, and the average settles near 70%. The bigint index keeps its pages near 90%.</p>
<p>So the UUID index needs more pages for the same rows. Wider keys and emptier pages together make it close to twice the size of the bigint index. Every extra page is more to cache, more to vacuum and more to back up.</p>`,
        code: `SELECT avg_leaf_density FROM pgstatindex('orders_seq_pkey');   -- about 90
SELECT avg_leaf_density FROM pgstatindex('orders_uuid_pkey');  -- about 70

SELECT pg_size_pretty(pg_relation_size('orders_seq_pkey')),
       pg_size_pretty(pg_relation_size('orders_uuid_pkey'));`,
        blocks: [...seq(SEQ_SPLIT), ...rnd(RND_AFTER)],
        links: [sibling],
        rows: [
          row(cols('orders_seq_pkey', '5', '≈ 90%', 'rightmost page'), 'key', 'bigint'),
          row(cols('orders_uuid_pkey', '6', '≈ 70%', 'anywhere'), 'key', 'uuid v4'),
        ],
      },
      {
        ...differentPage,
        blocks: [...seq(SEQ_SPLIT, { focus: 5 }), ...rnd(RND_AFTER, { focus: [2, 4, 6] })],
        links: [sibling],
        rows: [
          row(cols('orders_seq_pkey', '5', '≈ 90%', 'the same page'), 'key', 'bigint'),
          row(cols('orders_uuid_pkey', '6', '≈ 70%', 'a different page'), 'warning', 'uuid v4'),
        ],
      },
      {
        title: 'A key that grows fixes it',
        body: `<p>The fix is a key that grows over time: a <code>bigint</code> identity, or a version 7 UUID. A UUIDv7 starts with a 48-bit timestamp, so new keys sort after old ones and land at the right edge, just like a bigint. PostgreSQL 18 makes them with <code>uuidv7()</code>.</p>
<p>For an index that already has random keys, <code>REINDEX</code> packs its pages back to the fill factor. The next random inserts start splitting them again.</p>`,
        code: `-- PostgreSQL 18
CREATE TABLE orders_v7 (
  id uuid DEFAULT uuidv7() PRIMARY KEY,
  note text
);

REINDEX INDEX CONCURRENTLY orders_uuid_pkey;`,
        blocks: [...seq(SEQ_SPLIT, { focus: 5 }), ...rnd(RND_AFTER)],
        links: [sibling],
        rows: [
          row(cols('orders_seq_pkey', '5', '≈ 90%', 'rightmost page'), 'key', 'bigint'),
          row(cols('orders_uuid_pkey', '6', '≈ 70%', 'anywhere'), 'warning', 'uuid v4'),
          row(cols('orders_v7_pkey', '—', '≈ 90%', 'rightmost page'), 'key', 'uuid v7'),
        ],
      },
    ],
  },
  takeaways: [
    'A full leaf page splits. At the right edge, PostgreSQL leaves the old page at the fill factor (90% by default); in the middle, it splits about half and half.',
    'Random keys such as UUIDv4 insert into random pages, so pages average about 70% full and the index grows larger.',
    'Random inserts touch many different pages: more reads from disk and more full-page copies in the WAL.',
    'Prefer keys that grow: a bigint identity, or uuidv7() in PostgreSQL 18.',
  ],
  further: [
    {
      label: 'CREATE INDEX: fillfactor for B-trees',
      href: 'https://www.postgresql.org/docs/current/sql-createindex.html#SQL-CREATEINDEX-STORAGE-PARAMETERS',
    },
    {
      label: 'nbtsplitloc.c: where a B-tree page splits',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/access/nbtree/nbtsplitloc.c',
    },
    { label: 'pgstattuple: pgstatindex', href: 'https://www.postgresql.org/docs/current/pgstattuple.html' },
    {
      label: 'UUID functions (uuidv7 in PostgreSQL 18)',
      href: 'https://www.postgresql.org/docs/18/functions-uuid.html',
    },
    {
      label: 'WAL configuration: full_page_writes',
      href: 'https://www.postgresql.org/docs/current/runtime-config-wal.html#GUC-FULL-PAGE-WRITES',
    },
  ],
};
