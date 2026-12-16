import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: a two-level GiST index on the booking ranges of one room. The root page (back) holds one entry
 * per leaf page, each the smallest range covering everything below it. Two leaf pages (front) hold the
 * bookings, labelled with their days. A search follows every root entry that overlaps the query; a new
 * booking that overlaps an existing one is rejected (dead).
 */

const ROOT = { x0: 2, y0: 0 };
const LEAF_A = { x0: 0, y0: 3 };
const LEAF_B = { x0: 4, y0: 3 };
/** Index entries are a little wider than a default tuple (0.86, centred on the tile) so "14-20" fits on top. */
const wide = (b: Block): Block => ({ ...b, x: b.x - 0.07, w: 0.86 });

const root = (focus: string[] = [], dim: string[] = []): Block[] => [
  wide(tup('r1', 1, dim.includes('r1') ? 'neutral' : 'header', '1-8', { ...ROOT, focus: focus.includes('r1') })),
  wide(tup('r2', 2, dim.includes('r2') ? 'neutral' : 'header', '9-20', { ...ROOT, focus: focus.includes('r2') })),
];
const leaves = (focus: string[] = [], dim: string[] = []): Block[] => [
  wide(tup('a1', 1, dim.includes('a1') ? 'neutral' : 'key', '1-3', { ...LEAF_A, focus: focus.includes('a1') })),
  wide(tup('a2', 2, dim.includes('a2') ? 'neutral' : 'key', '4-6', { ...LEAF_A, focus: focus.includes('a2') })),
  wide(tup('b1', 1, dim.includes('b1') ? 'neutral' : 'key', '9-12', { ...LEAF_B, focus: focus.includes('b1') })),
  wide(tup('b2', 2, dim.includes('b2') ? 'neutral' : 'key', '14-20', { ...LEAF_B, focus: focus.includes('b2') })),
];
const candidate = (kind: Block['kind'], label = '5-7'): Block =>
  wide(tup('cand', 3, kind, label, { ...LEAF_A, focus: true }));
const down = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });

const fact = (what: string, detail: string, state: InspectorRow['state'] = 'neutral', label = 'note') =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'gist-exclusion',
  module: 'indexes',
  title: 'Ranges that must not overlap',
  summary:
    'A unique index can stop two equal values, but not two bookings of the same room for overlapping days. Watch a GiST index group ranges under covering ranges, search only the branches that can overlap, and refuse a double booking. These are GiST indexes and exclusion constraints.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['How an index finds a row in 3 hops'],
  scene: {
    floors: [
      { x: ROOT.x0, y: ROOT.y0, cols: 2, rows: 1, numbers: false, label: 'GiST root page' },
      { x: LEAF_A.x0, y: LEAF_A.y0, cols: 3, rows: 1, numbers: false, label: 'leaf page' },
      { x: LEAF_B.x0, y: LEAF_B.y0, cols: 3, rows: 1, numbers: false, label: 'leaf page' },
    ],
    legend: [
      { kind: 'header', label: 'covering range (inner entry)' },
      { kind: 'key', label: 'booking (leaf entry)' },
      { kind: 'neutral', label: 'skipped by the search' },
      { kind: 'new', label: 'new booking being checked' },
      { kind: 'dead', label: 'rejected' },
    ],
    inspector: {
      title: 'Bookings of room 101',
      hint: 'days of December as ranges',
      columns: ['entry', 'detail'],
    },
    steps: [
      {
        title: 'A rule UNIQUE cannot express',
        body: `<p>A hotel must never book room 101 twice for the same night. A unique index only stops two <em>equal</em> values, and two bookings for days 4–6 and 5–7 are not equal: they overlap.</p>
<p>PostgreSQL stores such periods as <em>range types</em>: <code>daterange</code>, <code>tstzrange</code>, <code>int4range</code> and others. The <code>&amp;&amp;</code> operator asks whether two ranges overlap, and that is the comparison this rule needs.</p>`,
        code: `CREATE TABLE bookings (room int, during daterange);

SELECT daterange('2026-12-04', '2026-12-07') && daterange('2026-12-05', '2026-12-08');
-- true: they overlap`,
        blocks: [...leaves()],
        rows: [
          fact('booking', 'days 1-3, 4-6, 9-12, 14-20', 'live', 'rows'),
          fact('UNIQUE', 'compares equality only', 'warning', 'no help'),
        ],
      },
      {
        title: 'GiST groups ranges under covering ranges',
        body: `<p>A <em>GiST</em> index, short for Generalized Search Tree, is a balanced tree like a B-tree, but its inner entries are not split points. Each one is a summary that covers everything below it; for ranges, the smallest range containing all of them.</p>
<p>Here the root has two entries: days 1–8 covers the first leaf page, days 9–20 the second. Data types plug in their own rules for building and comparing these summaries.</p>`,
        code: `CREATE INDEX ON bookings USING gist (during);`,
        blocks: [...root(['r1', 'r2']), ...leaves()],
        links: [down('r1', 'a1'), down('r2', 'b1')],
        rows: [
          fact('root entry 1-8', 'covers bookings 1-3 and 4-6', 'neutral', 'inner'),
          fact('root entry 9-20', 'covers bookings 9-12 and 14-20', 'neutral', 'inner'),
        ],
      },
      {
        title: 'Search only branches that can overlap',
        body: `<p>To find bookings that overlap days 5–7, the search checks each root entry. Days 1–8 overlaps 5–7, so it descends into that leaf page. Days 9–20 cannot contain anything that overlaps, so that whole branch is skipped.</p>
<p>In the leaf, 4–6 overlaps and is returned. Unlike B-tree split points, covering ranges may overlap each other, so a search can follow several branches; the index stays useful as long as they mostly do not.</p>`,
        code: `EXPLAIN SELECT * FROM bookings
WHERE during && daterange('2026-12-05', '2026-12-08');
-- Bitmap Index Scan on bookings_during_idx
--   Index Cond: (during && '[2026-12-05,2026-12-08)'::daterange)`,
        ask: {
          kind: 'pick',
          prompt: 'A search for bookings that overlap days 5–7 starts at the root. Which root entry can it skip?',
          answer: 'r2',
          explain: 'Days 9–20 cannot hold a booking that overlaps days 5–7, so the search skips that whole branch.',
        },
        blocks: [...root(['r1'], ['r2']), ...leaves(['a2'], ['b1', 'b2'])],
        links: [down('r1', 'a2')],
        rows: [
          fact('1-8 && 5-7', 'overlaps: descend', 'live', 'follow'),
          fact('9-20 && 5-7', 'no overlap: skip the branch', 'neutral', 'skip'),
          fact('4-6', 'overlaps: match', 'warning', 'match'),
        ],
      },
      {
        title: 'An exclusion constraint',
        body: `<p>An <em>exclusion constraint</em> generalizes UNIQUE: no two rows may make all the listed comparisons true. <code>room WITH =, during WITH &amp;&amp;</code> means no two rows with the same room and overlapping dates.</p>
<p>Equality on a plain <code>int</code> inside a GiST index needs the <code>btree_gist</code> extension, which ships with PostgreSQL. The constraint builds its own GiST index on both columns. Without it, the constraint would need a range-only rule, which cannot tell rooms apart.</p>`,
        code: `CREATE EXTENSION btree_gist;

ALTER TABLE bookings ADD CONSTRAINT no_double_booking
  EXCLUDE USING gist (room WITH =, during WITH &&);`,
        blocks: [...root(), ...leaves()],
        rows: [
          fact('room WITH =', 'same room', 'neutral', 'part 1'),
          fact('during WITH &&', 'overlapping days', 'neutral', 'part 2'),
          fact('both true for two rows', 'not allowed', 'warning', 'rule'),
        ],
      },
      {
        title: 'A double booking is refused',
        body: `<p>Now someone books room 101 for days 5–7. Before the row is accepted, PostgreSQL searches the constraint's index for a row with room 101 whose dates overlap 5–7, the same descent as before.</p>
<p>It finds the 4–6 booking, so the insert fails and nothing is written. The check happens inside the database, so no application code path can skip it.</p>`,
        code: `INSERT INTO bookings VALUES (101, daterange('2026-12-05', '2026-12-08'));
-- ERROR: conflicting key value violates exclusion constraint "no_double_booking"
-- DETAIL: Key (room, during)=(101, [2026-12-05,2026-12-08))
--   conflicts with existing key (room, during)=(101, [2026-12-04,2026-12-07)).`,
        ask: {
          kind: 'choose',
          prompt:
            'Room 101 is booked for days 4–6, and the table has the exclusion constraint on room and dates. Someone books room 101 for days 5–7. What happens?',
          options: [
            'The insert fails with an error and nothing is written',
            'The insert succeeds, because 5–7 is not equal to 4–6',
            'PostgreSQL shortens the new booking to the days that are free',
          ],
          answer: 0,
          explain:
            'The ranges overlap in the same room, so the constraint finds the conflict in its index and refuses the row.',
        },
        blocks: [...root(['r1'], ['r2']), ...leaves(['a2'], ['b1', 'b2']), candidate('dead')],
        links: [down('r1', 'a2'), { id: 'cand-a2', from: 'cand', to: 'a2', kind: 'sees' }],
        rows: [fact('new 5-7', 'overlaps 4-6 in room 101', 'dead', 'rejected')],
      },
      {
        title: 'Two inserts at the same moment',
        body: `<p>Like a unique index, an exclusion constraint handles races. If two sessions insert overlapping bookings at once, the second one finds the first one's uncommitted row in the index and waits for it to commit or roll back.</p>
<p>If the first commits, the second fails with the same error; if it rolls back, the second goes ahead. Checking for overlaps in application code with a <code>SELECT</code> first cannot give that guarantee.</p>`,
        code: `-- session A
BEGIN; INSERT INTO bookings VALUES (101, daterange('2026-12-07', '2026-12-09'));
-- session B
INSERT INTO bookings VALUES (101, daterange('2026-12-07', '2026-12-08'));  -- waits for A`,
        blocks: [...root(), ...leaves(), candidate('new', '7-8')],
        rows: [
          fact('A: 7-8 (uncommitted)', 'in the index', 'new', 'pending'),
          fact('B: day 7', 'overlaps A: waits for A', 'warning', 'waiting'),
        ],
      },
      {
        title: 'Nearest first',
        body: `<p>GiST can also return rows in order of distance with <code>ORDER BY column &lt;-&gt; value LIMIT n</code>, walking the tree closest-first instead of sorting the whole table. The classic use is "the five shops nearest to this point".</p>
<p>The built-in geometric types support it, PostGIS builds on it for maps, and <code>btree_gist</code> adds distance for plain numbers and timestamps.</p>`,
        code: `CREATE TABLE shops (name text, location point);
CREATE INDEX ON shops USING gist (location);

SELECT name FROM shops
ORDER BY location <-> point(40.41, 49.87)
LIMIT 5;   -- Index Scan, nearest first`,
        blocks: [...root(['r1', 'r2']), ...leaves()],
        rows: [fact('ORDER BY <-> LIMIT 5', 'index walks closest entries first', 'live', 'knn')],
      },
      {
        title: 'When GiST is the right index',
        body: `<p>Use GiST when the question is overlap, containment or distance rather than equality or order: ranges, geometry, IP networks, and constraints like the booking rule. For plain equality and sorting, a B-tree is smaller and faster.</p>
<p>GiST indexes take longer to build and update than B-trees, and for some types the index can only say "maybe", so rows are rechecked against the table, as with BRIN.</p>`,
        code: `SELECT amname FROM pg_am WHERE amtype = 'i';
-- btree, hash, gist, gin, spgist, brin`,
        blocks: [...root(), ...leaves()],
        rows: [
          fact('GiST', 'overlap, containment, distance', 'live', 'use'),
          fact('B-tree', 'equality, ranges of values, ORDER BY', 'neutral', 'default'),
          fact('GIN', 'elements inside arrays, JSON, text', 'neutral', 'other'),
        ],
      },
    ],
  },
  takeaways: [
    'GiST is a balanced tree whose inner entries summarize everything below them; for ranges, a covering range.',
    'A search follows every branch whose summary can match, so overlap and containment queries skip most of the index.',
    'An exclusion constraint such as EXCLUDE USING gist (room WITH =, during WITH &&) forbids overlapping bookings, race-free; equality on scalar columns needs btree_gist.',
    'GiST also serves nearest-neighbour queries with ORDER BY <-> LIMIT n.',
  ],
  further: [
    { label: 'GiST indexes', href: 'https://www.postgresql.org/docs/current/gist.html' },
    { label: 'Range types and constraints on ranges', href: 'https://www.postgresql.org/docs/current/rangetypes.html' },
    { label: 'CREATE TABLE: EXCLUDE', href: 'https://www.postgresql.org/docs/current/sql-createtable.html' },
    { label: 'btree_gist', href: 'https://www.postgresql.org/docs/current/btree-gist.html' },
  ],
};
