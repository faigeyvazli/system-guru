import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: a materialized view of daily totals (back floor, one tile per day) above the orders table
 * (front floor, orders labelled with their day). A plain view has no rows, so the back floor stays empty
 * while it is the subject. A full REFRESH builds new rows (new ids drop in); REFRESH CONCURRENTLY keeps
 * unchanged rows, leaves the changed row's old version dead and writes the new one into free space (tile 4).
 */

const MV_Y = 0;
const ORD_Y = 3;
const ORD_X = 1;
const ORDER_DAYS = ['d1', 'd1', 'd2', 'd2', 'd3', 'd3', 'd2'];

const orders = (count = 5, opts: { focus?: number[]; fresh?: number[] } = {}): Block[] =>
  ORDER_DAYS.slice(0, count).map((d, i) =>
    tup(`o${i + 1}`, i + 1, opts.fresh?.includes(i + 1) ? 'new' : 'live', d, {
      x0: ORD_X,
      y0: ORD_Y,
      focus: opts.focus?.includes(i + 1),
    }),
  );

type MvRow = { id: string; day: number; total: string; kind?: Block['kind']; focus?: boolean };
const mv = (rowsIn: MvRow[]): Block[] =>
  rowsIn.map((m) => tup(m.id, m.day, m.kind ?? 'key', m.total, { y0: MV_Y, focus: m.focus }));
const V1: MvRow[] = [
  { id: 'a1', day: 1, total: '30' },
  { id: 'a2', day: 2, total: '45' },
  { id: 'a3', day: 3, total: '20' },
];
const fills = (pairs: [number, string][]): Link[] =>
  pairs.map(([o, m]) => ({ id: `o${o}-${m}`, from: `o${o}`, to: m, kind: 'points' }));

const out = (what: string, value: string, state: InspectorRow['state'], label: string) =>
  row([what, value], state, label);

export const lesson: Lesson = {
  slug: 'materialized-views',
  module: 'objects',
  title: 'A view is a query, a materialized view is a table',
  summary:
    'A view stores no rows: every query on it runs its definition again. A materialized view stores the result and goes stale until refreshed. Watch both, and see what REFRESH locks, what CONCURRENTLY changes, and what it leaves behind. These are views and materialized views.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['How a subquery becomes a join', 'Why one ALTER TABLE froze everything'],
  scene: {
    floors: [
      { x: 0, y: MV_Y, cols: 4, rows: 1, numbers: false, label: 'daily_totals · stored rows' },
      { x: ORD_X, y: ORD_Y, cols: 7, rows: 1, numbers: false, label: 'orders · label = day' },
    ],
    legend: [
      { kind: 'live', label: 'order' },
      { kind: 'new', label: 'order added later' },
      { kind: 'key', label: 'stored view row' },
      { kind: 'expiring', label: 'stored row, out of date' },
      { kind: 'dead', label: 'old version, dead' },
    ],
    inspector: {
      title: 'What is stored, what runs',
      hint: 'totals per day; example numbers',
      columns: ['object', 'state'],
    },
    steps: [
      {
        title: 'A view stores a query',
        body: `<p><code>CREATE VIEW</code> stores a name and a query, nothing else. The view <code>daily</code> has no rows of its own and takes no space beyond its entry in the catalog. Its definition is the query that groups <code>orders</code> by day.</p>
<p>Views give a long query a name, hide columns from some users, and let you change the tables underneath without changing every query that uses them.</p>`,
        code: `CREATE VIEW daily AS
  SELECT day, sum(total) AS total FROM orders GROUP BY day;

SELECT definition FROM pg_views WHERE viewname = 'daily';`,
        blocks: [...orders()],
        rows: [
          out('daily (view)', 'definition only, 0 rows stored', 'neutral', 'query'),
          out('orders', '5 rows', 'live', 'table'),
        ],
      },
      {
        title: 'Querying a view runs its query',
        body: `<p>When you query a view, PostgreSQL's <em>rewriter</em> replaces the view with its definition before planning, as if you had written the subquery yourself. Views are built on the rule system, and this substitution is the rule every view has.</p>
<p>So the planner sees one query and can push your filter on <code>day</code> down into the scan of <code>orders</code>. And every query on the view does the grouping again, on current data.</p>`,
        code: `EXPLAIN SELECT * FROM daily WHERE day = 'd3';
-- GroupAggregate
--   -> ... Scan on orders
--        Filter / Index Cond: (day = 'd3')`,
        blocks: [...orders(5, { focus: [5] })],
        rows: [
          out('rewritten query', 'grouping over orders, filtered to d3', 'live', 'runs'),
          out('rows read', 'the d3 orders only', 'live', 'pushed down'),
        ],
      },
      {
        title: 'Whose permissions apply',
        body: `<p>By default, access to the tables behind a view is checked with the privileges of the view's owner, not the user querying it. That lets a view expose a few columns of a table its users cannot read directly.</p>
<p>Since PostgreSQL 15, <code>security_invoker = true</code> checks the caller's privileges instead, which matters when tables use row-level security. A security-sensitive view also wants <code>security_barrier</code>, so the planner does not evaluate user functions before the view's own filters.</p>`,
        code: `CREATE VIEW my_orders WITH (security_invoker = true) AS
  SELECT * FROM orders;           -- PostgreSQL 15 and later

GRANT SELECT ON daily TO reporting;  -- no grant on orders needed`,
        blocks: [...orders()],
        rows: [
          out('default', "view owner's privileges", 'neutral', 'owner'),
          out('security_invoker (15+)', "caller's privileges", 'live', 'invoker'),
        ],
      },
      {
        title: 'A materialized view stores the result',
        body: `<p><code>CREATE MATERIALIZED VIEW</code> runs the query once and stores the result in a real table, with its own data file. Reading it is reading three small rows instead of grouping every order again.</p>
<p>It can have indexes like any table. Creating it takes as long as running the query once, plus room for the result. The price: the stored rows are a snapshot of the moment the query ran.</p>`,
        code: `CREATE MATERIALIZED VIEW daily_totals AS
  SELECT day, sum(total) AS total FROM orders GROUP BY day;

CREATE UNIQUE INDEX ON daily_totals (day);

SELECT pg_relation_filepath('daily_totals');  -- a real file`,
        blocks: [...mv(V1.map((m) => ({ ...m, focus: true }))), ...orders()],
        links: fills([
          [1, 'a1'],
          [3, 'a2'],
          [5, 'a3'],
        ]),
        rows: [
          out('daily_totals', '3 rows stored', 'key', 'stored'),
          out('reads', 'scan 3 rows, no grouping', 'live', 'fast'),
        ],
      },
      {
        title: 'New orders do not reach it',
        body: `<p>An order for day 3 arrives. The view <code>daily</code> includes it at once, because it runs its query each time. The materialized view still says 20 for day 3: nothing updates it.</p>
<p>PostgreSQL has no built-in incremental maintenance for materialized views. Stored rows change only when you refresh, and every refresh runs the whole query again. Every reader of a materialized view gets data as old as its last refresh.</p>`,
        code: `INSERT INTO orders (day, total) VALUES ('d3', 15);

SELECT total FROM daily        WHERE day = 'd3';  -- 35
SELECT total FROM daily_totals WHERE day = 'd3';  -- 20 (stale)`,
        blocks: [
          ...mv([V1[0], V1[1], { ...V1[2], kind: 'expiring', focus: true }]),
          ...orders(6, { fresh: [6], focus: [6] }),
        ],
        rows: [
          out('daily (view)', 'd3 = 35, current', 'live', 'fresh'),
          out('daily_totals', 'd3 = 20, out of date', 'warning', 'stale'),
        ],
      },
      {
        title: 'REFRESH rebuilds, and blocks reads',
        ask: {
          kind: 'choose',
          prompt:
            'Another session runs <code>SELECT * FROM daily_totals</code> while a plain <code>REFRESH MATERIALIZED VIEW daily_totals</code> is running. What happens to the <code>SELECT</code>?',
          options: [
            'It reads the old rows until the refresh ends',
            'It waits until the refresh ends',
            'It reads a mix of old and new rows',
          ],
          answer: 1,
          explain: 'A plain refresh swaps in a new data file under an ACCESS EXCLUSIVE lock, so readers wait.',
        },
        body: `<p><code>REFRESH MATERIALIZED VIEW</code> runs the query into a brand-new data file and swaps it in for the old one. For that it takes an ACCESS EXCLUSIVE lock, the strongest mode.</p>
<p>So while the refresh runs, every <code>SELECT</code> on <code>daily_totals</code> waits, and as the lock-queue lesson showed, new queries pile up behind it. A refresh that takes ten minutes makes the view unreadable for ten minutes.</p>`,
        code: `REFRESH MATERIALIZED VIEW daily_totals;
-- holds AccessExclusiveLock on daily_totals until done

SELECT * FROM daily_totals;   -- in another session: waits`,
        blocks: [
          ...mv([
            { id: 'b1', day: 1, total: '30', focus: true },
            { id: 'b2', day: 2, total: '45', focus: true },
            { id: 'b3', day: 3, total: '35', focus: true },
          ]),
          ...orders(6),
        ],
        links: fills([
          [1, 'b1'],
          [3, 'b2'],
          [5, 'b3'],
          [6, 'b3'],
        ]),
        rows: [
          out('REFRESH', 'new file swapped in', 'key', 'rebuilt'),
          out('lock', 'ACCESS EXCLUSIVE: reads wait', 'warning', 'blocks'),
        ],
      },
      {
        title: 'CONCURRENTLY: change only the differences',
        ask: {
          kind: 'choose',
          prompt:
            'A new order raises day 2 from 45 to 50. What does <code>REFRESH MATERIALIZED VIEW CONCURRENTLY</code> do to the stored rows?',
          options: [
            'It rewrites every row into a new data file',
            'It changes the 45 to 50 in place',
            'It deletes the old day 2 row and inserts a new one',
          ],
          answer: 2,
          explain:
            'CONCURRENTLY applies only the differences as deletes and inserts, so the old day 2 row stays as a dead version.',
        },
        body: `<p><code>REFRESH … CONCURRENTLY</code> computes the new result into a temporary table, compares it with the stored rows, and applies only the differences as <code>DELETE</code>s and <code>INSERT</code>s. It holds an EXCLUSIVE lock, which still lets <code>SELECT</code>s run.</p>
<p>It needs a unique index on plain columns that covers every row, and it is slower when many rows change. Each change leaves a dead row version behind, so the view needs vacuuming like any table.</p>`,
        code: `INSERT INTO orders (day, total) VALUES ('d2', 5);

REFRESH MATERIALIZED VIEW CONCURRENTLY daily_totals;
-- needs a UNIQUE index, e.g. on (day)
-- day 2: old row deleted, new row inserted; others untouched`,
        blocks: [
          ...mv([
            { id: 'b1', day: 1, total: '30' },
            { id: 'b2', day: 2, total: '45', kind: 'dead' },
            { id: 'b3', day: 3, total: '35' },
            { id: 'c2', day: 4, total: '50', focus: true },
          ]),
          ...orders(7, { fresh: [7], focus: [7] }),
        ],
        rows: [
          out('day 1, day 3', 'unchanged, not rewritten', 'key', 'kept'),
          out('day 2', 'old row dead, new row 50', 'dead', 'replaced'),
          out('lock', 'EXCLUSIVE: reads continue', 'live', 'reads ok'),
        ],
      },
      {
        title: 'Which one to use',
        body: `<p>A view is always current and costs its full query on every read. A materialized view reads fast but is only as fresh as its last refresh, and each refresh reruns everything. Schedule refreshes with cron or a job runner, with <code>CONCURRENTLY</code> if readers cannot wait.</p>
<p>When results must be current and reads must be fast, a summary table kept up to date by triggers is the third option: the next lesson shows what triggers cost on every write.</p>`,
        code: `-- refresh every 10 minutes, without blocking readers
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_totals;

SELECT schemaname, matviewname, ispopulated FROM pg_matviews;`,
        blocks: [
          ...mv([
            { id: 'b1', day: 1, total: '30' },
            { id: 'b2', day: 2, total: '45', kind: 'dead' },
            { id: 'b3', day: 3, total: '35' },
            { id: 'c2', day: 4, total: '50' },
          ]),
          ...orders(7),
        ],
        rows: [
          out('view', 'always current; full query per read', 'neutral', 'choice'),
          out('materialized view', 'fast reads; fresh as of last refresh', 'key', 'choice'),
          out('trigger-maintained table', 'current and fast; cost on every write', 'neutral', 'choice'),
        ],
      },
    ],
  },
  takeaways: [
    'A view stores only its query; the rewriter replaces it with its definition, so every read runs the query on current data and filters can be pushed down.',
    'A materialized view stores the result in a real table that can be indexed, and goes stale until refreshed; there is no built-in incremental refresh.',
    'REFRESH swaps in a new file under an ACCESS EXCLUSIVE lock, so reads wait. REFRESH CONCURRENTLY applies only the differences under an EXCLUSIVE lock, needs a unique index, and leaves dead rows.',
    "Views check the owner's privileges by default; security_invoker (15+) uses the caller's.",
  ],
  further: [
    { label: 'Views and the rule system', href: 'https://www.postgresql.org/docs/current/rules-views.html' },
    { label: 'Materialized views', href: 'https://www.postgresql.org/docs/current/rules-materializedviews.html' },
    {
      label: 'REFRESH MATERIALIZED VIEW',
      href: 'https://www.postgresql.org/docs/current/sql-refreshmaterializedview.html',
    },
    {
      label: 'CREATE VIEW: security_invoker, security_barrier',
      href: 'https://www.postgresql.org/docs/current/sql-createview.html',
    },
  ],
};
