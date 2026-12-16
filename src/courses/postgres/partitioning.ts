import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one floor, one tile per month of events, with the parent table standing behind it as a pillar.
 * Step 1 shows the unpartitioned table as one long slab; from step 2 each month is its own block (its own
 * table). Pruned partitions turn grey; the partition a statement reads or writes is focused. The parent
 * points at partitions an INSERT is routed to.
 */

const MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan'];
const TABLE = (m: string) =>
  `events_2026_${{ Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12', Jan: '01' }[m]}`;

type Mode = 'live' | 'pruned' | 'read';
const parts = (months: string[], modes: Partial<Record<string, Mode>> = {}, base: Mode = 'live'): Block[] =>
  months.map((m) => {
    const mode = modes[m] ?? base;
    const n = MONTHS.indexOf(m) + 1;
    return tup(`p-${m}`, n, mode === 'pruned' ? 'neutral' : 'live', m, { focus: mode === 'read' });
  });

const parent = (focus = false): Block =>
  pillar('parent', 2.6, -1.8, 'events (parent)', { kind: 'header', h: 1.3, focus });
const slab: Block = { id: 'slab', x: 0.14, y: 0.14, w: 5.72, d: 0.72, h: 0.6, kind: 'live', label: 'all' };
const route = (m: string): Link => ({ id: `route-${m}`, from: 'parent', to: `p-${m}`, kind: 'points' });

const SIX = MONTHS.slice(0, 6);
const partRow = (m: string, mode: Mode, note = '100 M rows'): InspectorRow =>
  row(
    [TABLE(m), note, mode === 'pruned' ? 'skipped' : mode === 'read' ? 'scanned' : '—'],
    mode === 'pruned' ? 'neutral' : mode === 'read' ? 'warning' : 'live',
    mode === 'pruned' ? 'pruned' : mode === 'read' ? 'read' : 'partition',
  );

export const lesson: Lesson = {
  slug: 'partitioning',
  module: 'scale',
  title: 'Splitting a table by date',
  summary:
    'A table with 600 million rows is slow to search and painful to clean up. Watch it split into one table per month, see inserts land in the right one, queries skip the months they cannot need, and an old month disappear in a millisecond. These are partitioning and partition pruning.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Who cleans up old rows', 'Reading EXPLAIN ANALYZE line by line'],
  scene: {
    cols: 7,
    rows: 1,
    floorLabel: 'events · one partition per month',
    legend: [
      { kind: 'header', label: 'partitioned table (no rows)' },
      { kind: 'live', label: 'partition' },
      { kind: 'neutral', label: 'pruned: never read' },
    ],
    inspector: {
      title: 'Partitions',
      hint: 'row counts are examples',
      columns: ['table', 'rows', 'this query'],
    },
    steps: [
      {
        title: 'One table, six months',
        body: `<p>An <code>events</code> table gets 100 million rows a month and keeps six months: 600 million rows in one table. Queries almost always ask for recent days, yet every index covers all six months.</p>
<p>Removing the oldest month is worse. <code>DELETE</code> marks 100 million rows dead, writes all of that to the WAL, and leaves <code>VACUUM</code> hours of cleanup. Until then the table and its indexes stay just as large.</p>`,
        code: `DELETE FROM events WHERE created_at < '2026-08-01';
-- DELETE 100000000   (and 100 million dead rows to vacuum)`,
        blocks: [slab],
        rows: [row(['events', '600 M rows', 'one table'], 'live', 'table')],
      },
      {
        title: 'One table per month',
        body: `<p>With <em>declarative partitioning</em>, <code>events</code> becomes a partitioned table: a parent that holds no rows itself, and a set of partitions that do. Each partition is an ordinary table with its own files, indexes and vacuum, covering one range of the partition key, here <code>created_at</code>.</p>
<p>Queries still name <code>events</code>. An index created on the parent is created on every partition.</p>`,
        code: `CREATE TABLE events (
  id bigint, user_id int, created_at timestamptz NOT NULL, payload jsonb
) PARTITION BY RANGE (created_at);

CREATE TABLE events_2026_07 PARTITION OF events
  FOR VALUES FROM ('2026-07-01') TO ('2026-08-01');
-- ... one per month ...
CREATE INDEX ON events (created_at);  -- on every partition`,
        blocks: [parent(true), ...parts(SIX, {}, 'live')],
        rows: SIX.map((m) => partRow(m, 'live')),
      },
      {
        title: 'Inserts find their month',
        body: `<p>An <code>INSERT</code> into <code>events</code> is routed by its <code>created_at</code> to the one partition whose range contains it, here December. Ranges include their lower bound and exclude their upper bound, so midnight on 1 December belongs to December.</p>
<p>A row that fits no partition is rejected. A <em>default partition</em> catches such rows instead, but then adding a partition later has to check the default for rows that belong to it.</p>`,
        code: `INSERT INTO events (id, user_id, created_at)
VALUES (1, 42, '2026-12-15 10:00');   -- goes to events_2026_12

INSERT INTO events (id, user_id, created_at) VALUES (2, 42, '2027-03-01');
-- ERROR: no partition of relation "events" found for row`,
        ask: {
          kind: 'pick',
          prompt: 'A new row arrives with <code>created_at = 2026-12-15 10:00</code>. Which partition receives it?',
          answer: 'p-Dec',
          explain:
            "An insert goes to the one partition whose range contains the row's key, and 15 December falls in the December range.",
        },
        blocks: [parent(), ...parts(SIX, { Dec: 'read' })],
        links: [route('Dec')],
        rows: [partRow('Nov', 'live'), partRow('Dec', 'read', '100 M rows + 1')],
      },
      {
        title: 'Pruning: skip what cannot match',
        body: `<p>For a query on November, the planner compares the <code>WHERE</code> clause with each partition's range and leaves out every partition that cannot contain a match. This is <em>partition pruning</em>. The plan reads one partition of 100 million rows instead of six.</p>
<p>The skipped partitions are not scanned, not even their indexes. With conditions on constants, pruning happens while planning, and the plan does not mention the other months at all.</p>`,
        code: `EXPLAIN SELECT count(*) FROM events
WHERE created_at >= '2026-11-01' AND created_at < '2026-12-01';
-- Aggregate
--   -> ... Scan on events_2026_11 events
--   (no other partition appears)`,
        ask: {
          kind: 'choose',
          prompt:
            'A query asks only for November rows, with a condition on <code>created_at</code>. How many partitions does the plan read?',
          options: [
            'All six, because the index lives on the parent',
            'One: November',
            'Two: November and the month after it',
          ],
          answer: 1,
          explain:
            "The planner compares the <code>WHERE</code> clause with each partition's range and leaves out every partition that cannot contain a match.",
        },
        blocks: [parent(), ...parts(SIX, { Nov: 'read' }, 'pruned')],
        rows: SIX.map((m) => partRow(m, m === 'Nov' ? 'read' : 'pruned')),
      },
      {
        title: 'Pruning while running',
        body: `<p>Some values are only known when the query runs: <code>now()</code>, a parameter of a prepared statement, the result of a subquery. PostgreSQL then prunes at execution time instead. The plan lists the partitions, but the ones that cannot match are never started.</p>
<p><code>EXPLAIN ANALYZE</code> shows it as <code>Subplans Removed</code>. Here the last 7 days touch only December; five partitions are removed.</p>`,
        code: `EXPLAIN (ANALYZE) SELECT count(*) FROM events
WHERE created_at >= now() - interval '7 days';
-- Append
--   Subplans Removed: 5
--   -> ... Scan on events_2026_12 events`,
        blocks: [parent(), ...parts(SIX, { Dec: 'read' }, 'pruned')],
        rows: [...SIX.slice(0, 5).map((m) => partRow(m, 'pruned')), partRow('Dec', 'read')],
      },
      {
        title: 'No key in the query, no pruning',
        body: `<p>Pruning needs a condition on the partition key. <code>WHERE user_id = 42</code> says nothing about dates, so every partition must be searched: six index scans instead of one, which can be slower than a single big table.</p>
<p>The key also shapes constraints. A primary key or unique constraint must include every partition key column, because each partition's index can only enforce uniqueness inside that partition.</p>`,
        code: `EXPLAIN SELECT * FROM events WHERE user_id = 42;
-- Append
--   -> Index Scan ... on events_2026_07 ... (and five more)

ALTER TABLE events ADD PRIMARY KEY (id, created_at);  -- must include created_at`,
        blocks: [parent(), ...parts(SIX, {}, 'read')],
        rows: SIX.map((m) => partRow(m, 'read')),
      },
      {
        title: 'Dropping a month takes a moment',
        body: `<p>Now the cleanup that took hours. <code>DETACH PARTITION</code> turns July into a standalone table, and <code>DROP TABLE</code> deletes its files. No rows are deleted one by one, no dead rows are left, and nothing needs vacuuming. With <code>CONCURRENTLY</code>, available since PostgreSQL 14, the detach does not block queries on <code>events</code>.</p>
<p>January gets its partition before the month starts, often created by a scheduled job.</p>`,
        code: `ALTER TABLE events DETACH PARTITION events_2026_07 CONCURRENTLY;
DROP TABLE events_2026_07;

CREATE TABLE events_2027_01 PARTITION OF events
  FOR VALUES FROM ('2027-01-01') TO ('2027-02-01');`,
        blocks: [parent(), ...parts(MONTHS.slice(1), { Jan: 'read' })],
        links: [route('Jan')],
        rows: [
          row([TABLE('Jul'), '—', 'dropped'], 'dead', 'gone'),
          ...MONTHS.slice(1, 6).map((m) => partRow(m, 'live')),
          partRow('Jan', 'read', 'empty'),
        ],
      },
      {
        title: 'When to partition',
        body: `<p>Partitioning pays off when a table is very large and queries, inserts and deletes line up with the key: time series, logs, per-tenant data. The docs give a rule of thumb: the table should be bigger than the server's memory.</p>
<p>Keep the count sensible. The planner handles up to a few thousand partitions well when queries prune to a few; planning gets slower and uses more memory the more partitions survive pruning.</p>`,
        code: `SELECT count(*) AS partitions FROM pg_inherits
WHERE inhparent = 'events'::regclass;

SELECT pg_size_pretty(sum(pg_total_relation_size(inhrelid)))
FROM pg_inherits WHERE inhparent = 'events'::regclass;`,
        blocks: [parent(), ...parts(MONTHS.slice(1))],
        rows: [
          row(['good fit', 'queries filter on the key', 'old data dropped by range'], 'live', 'yes'),
          row(['poor fit', 'queries rarely use the key', 'small tables'], 'warning', 'no'),
        ],
      },
    ],
  },
  takeaways: [
    'A partitioned table holds no rows; each partition is an ordinary table covering one range (or list, or hash) of the partition key.',
    'Inserts are routed to the matching partition; a row with no partition is rejected unless there is a default partition.',
    'Partition pruning skips partitions that cannot match, at planning time for constants and at execution time for now(), parameters and subqueries. It needs a condition on the key.',
    'Dropping old data becomes DETACH PARTITION and DROP TABLE: instant, with no dead rows. Unique constraints must include the partition key.',
  ],
  further: [
    { label: 'Table partitioning', href: 'https://www.postgresql.org/docs/current/ddl-partitioning.html' },
    {
      label: 'Partition pruning',
      href: 'https://www.postgresql.org/docs/current/ddl-partitioning.html#DDL-PARTITION-PRUNING',
    },
    {
      label: 'Best practices for declarative partitioning',
      href: 'https://www.postgresql.org/docs/current/ddl-partitioning.html#DDL-PARTITIONING-DECLARATIVE-BEST-PRACTICES',
    },
    {
      label: 'ALTER TABLE: ATTACH and DETACH PARTITION',
      href: 'https://www.postgresql.org/docs/current/sql-altertable.html',
    },
  ],
};
