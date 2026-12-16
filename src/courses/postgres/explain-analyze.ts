import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the plan tree on one floor. The Sort sits at the back, the Nested Loop in front of it,
 * and its two children further forward, the outer scan to the left and the inner scan to the right,
 * so the tree reads top to bottom on screen and the upright labels never cross. Arrows point the way
 * rows flow: up from the scans to the Sort. A node is grey while only planned and teal once run.
 *
 * The numbers are one run of the lesson's query on the tables from "Three ways to join two tables";
 * times, costs and buffer counts on another machine will differ a little.
 */

type NodeId = 'sort' | 'loop' | 'outer' | 'inner';
const POS: Record<NodeId, [number, number]> = { sort: [0, 0], loop: [2, 2], outer: [2, 6], inner: [6, 2] };
const LABEL: Record<NodeId, string> = {
  sort: 'Sort',
  loop: 'Nested Loop',
  outer: 'Index Scan · orders',
  inner: 'Index Scan · customers',
};

const nodes = (opts: { ran?: boolean; focus?: NodeId[]; innerLabel?: string } = {}): Block[] =>
  (Object.keys(POS) as NodeId[]).map((id) => {
    const [x, y] = POS[id];
    const label = id === 'inner' && opts.innerLabel ? opts.innerLabel : LABEL[id];
    return pillar(id, x + 0.22, y + 0.22, label, {
      kind: opts.ran ? 'live' : 'snapshot',
      focus: opts.focus?.includes(id),
    });
  });

const flow: Link[] = [
  { id: 'outer-loop', from: 'outer', to: 'loop', kind: 'points' },
  { id: 'inner-loop', from: 'inner', to: 'loop', kind: 'points' },
  { id: 'loop-sort', from: 'loop', to: 'sort', kind: 'points' },
];

/** Inspector row per node: estimated rows, actual rows × loops, actual total time. */
const node = (
  name: string,
  est: string,
  act: string,
  time: string,
  state: InspectorRow['state'] = 'neutral',
  label?: string,
) => row([name, est, act, time], state, label ?? (act === '—' ? 'planned' : 'ran'));

const planned = [
  node('Sort', '10', '—', '—'),
  node('Nested Loop', '10', '—', '—'),
  node('Index Scan on orders', '10', '—', '—'),
  node('Index Scan on customers', '1 per loop', '—', '—'),
];
const ran = (focus: string[] = []) =>
  [
    ['Sort', '10', '10 × 1', '0.072'],
    ['Nested Loop', '10', '10 × 1', '0.054'],
    ['Index Scan on orders', '10', '10 × 1', '0.011'],
    ['Index Scan on customers', '1 per loop', '1 × 10', '0.004 × 10'],
  ].map(([n, e, a, t]) => node(n, e, a, t, focus.includes(n) ? 'warning' : 'live', focus.includes(n) ? 'look' : 'ran'));

const QUERY = `SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id
WHERE o.id <= 10
ORDER BY c.name;`;

export const lesson: Lesson = {
  slug: 'explain-analyze',
  module: 'planner',
  title: 'Reading EXPLAIN ANALYZE line by line',
  summary:
    'A query plan is a tree of steps, each printed with a guess and, after ANALYZE, what really happened. Learn to read it from the inside out, multiply by loops, compare estimates with actual rows and see which pages it touched. This is EXPLAIN (ANALYZE, BUFFERS).',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19; output shown in the 18 format',
  prerequisites: ['How PostgreSQL guesses row counts', 'Three ways to join two tables'],
  scene: {
    floors: [{ x: 0, y: 0, cols: 7, rows: 7, numbers: false, label: 'plan tree · rows flow up' }],
    legend: [
      { kind: 'snapshot', label: 'planned node' },
      { kind: 'live', label: 'node that ran' },
    ],
    inspector: {
      title: 'Plan nodes',
      hint: 'one run on a laptop; times and costs on yours will differ a little',
      columns: ['node', 'estimated rows', 'actual rows × loops', 'actual ms'],
    },
    steps: [
      {
        title: 'A plan is a tree of nodes',
        body: `<p><code>EXPLAIN</code> prints the plan the planner chose, without running it. Each line that starts with <code>-&gt;</code> is a <em>node</em>, one step of work, and the lines indented under it are its children. The indented details, such as <code>Index Cond</code>, belong to the node above them.</p>
<p>Rows flow upward. The two index scans feed the Nested Loop, the Nested Loop feeds the Sort, and the Sort, the top node, returns rows to you.</p>`,
        code: `EXPLAIN ${QUERY}
-- Sort
--   Sort Key: c.name
--   ->  Nested Loop
--         ->  Index Scan using orders_pkey on orders o
--               Index Cond: (id <= 10)
--         ->  Index Scan using customers_pkey on customers c
--               Index Cond: (id = o.customer_id)`,
        blocks: nodes({ focus: ['sort', 'loop', 'outer', 'inner'] }),
        links: flow,
        rows: planned,
      },
      {
        title: 'cost: a guess in page units',
        body: `<p>Each node carries <code>cost=startup..total</code>. The first number is the <em>startup cost</em>, the work before the node can return its first row; the second is the cost to return all of them. The unit is arbitrary: 1.0 is reading one 8 KB page in sequence, a random page is 4.0, handling one row 0.01.</p>
<p>A node's cost includes its children's. The Sort's startup cost, 91.87, is almost its total, because a sort has to read all its input before it can return the first row.</p>`,
        code: `-- Sort  (cost=91.87..91.89 ...)
--   ->  Nested Loop  (cost=0.71..91.70 ...)
--         ->  Index Scan using orders_pkey ...  (cost=0.42..8.60 ...)
--         ->  Index Scan using customers_pkey ...  (cost=0.29..8.30 ...)

SHOW seq_page_cost;    -- 1
SHOW random_page_cost; -- 4`,
        blocks: nodes({ focus: ['sort'] }),
        links: flow,
        rows: planned,
      },
      {
        title: 'rows and width are guesses too',
        body: `<p><code>rows=10</code> is the number of rows the planner expects the node to return, worked out from statistics. For the customers scan it is <code>rows=1</code>: one row each time it runs. <code>width=18</code> is the expected average size of one output row in bytes.</p>
<p>So far nothing has run. Every number in plain <code>EXPLAIN</code> output is an estimate, and an estimate can be wrong. To see what really happens, the query has to run.</p>`,
        code: `-- Sort  (cost=91.87..91.89 rows=10 width=18)
--   ->  Nested Loop  (cost=0.71..91.70 rows=10 width=18)
--         ->  Index Scan using orders_pkey ...  (... rows=10 width=8)
--         ->  Index Scan using customers_pkey ...  (... rows=1 width=18)`,
        blocks: nodes({ focus: ['outer', 'inner'] }),
        links: flow,
        rows: planned,
      },
      {
        title: 'ANALYZE runs the query',
        body: `<p><code>EXPLAIN ANALYZE</code> runs the query and adds what happened to each node: <code>actual time=first..last</code> in milliseconds, when the first and the last row came out, then <code>rows</code> and <code>loops</code>, the number of times the node ran.</p>
<p>It really runs. An <code>UPDATE</code> or <code>DELETE</code> under <code>EXPLAIN ANALYZE</code> changes data, so wrap it in <code>BEGIN</code> and <code>ROLLBACK</code>. Since PostgreSQL 18, actual rows print with two decimals, such as <code>rows=10.00</code>.</p>`,
        code: `EXPLAIN (ANALYZE) ${QUERY}
-- Sort  (cost=91.87..91.89 rows=10 width=18)
--       (actual time=0.071..0.072 rows=10.00 loops=1)

BEGIN;
EXPLAIN (ANALYZE) DELETE FROM orders WHERE id <= 10;
ROLLBACK;  -- the delete is undone`,
        ask: {
          kind: 'choose',
          prompt:
            'You run <code>EXPLAIN (ANALYZE) DELETE FROM orders WHERE id &lt;= 10</code> on its own, with no <code>BEGIN</code>. What happens to those orders?',
          options: [
            'They stay, because EXPLAIN only prints the plan',
            'They are deleted, because ANALYZE runs the statement',
            'They are deleted, but PostgreSQL rolls the change back after printing the plan',
          ],
          answer: 1,
          explain:
            '<code>EXPLAIN ANALYZE</code> really runs the statement, so a <code>DELETE</code> takes effect unless you roll it back.',
        },
        blocks: nodes({ ran: true, focus: ['sort', 'loop', 'outer', 'inner'] }),
        links: flow,
        rows: ran(),
      },
      {
        title: 'Read from the inside out',
        body: `<p>Start at the most indented nodes, which run first. The orders scan returned 10 rows by 0.011 ms. Each of those rows made the Nested Loop run the customers scan once, and the loop returned 10 pairs by 0.054 ms. The Sort sorted them in memory, <code>quicksort Memory: 25kB</code>, and was done at 0.072 ms.</p>
<p>A node's time includes its children's. To find the time spent in one node itself, subtract the time of the nodes under it.</p>`,
        code: `-- Sort  (actual time=0.071..0.072 rows=10.00 loops=1)
--   Sort Method: quicksort  Memory: 25kB
--   ->  Nested Loop  (actual time=0.019..0.054 rows=10.00 loops=1)
--         ->  Index Scan using orders_pkey ...
--               (actual time=0.008..0.011 rows=10.00 loops=1)`,
        blocks: nodes({ ran: true, focus: ['outer'] }),
        links: flow,
        rows: ran(['Index Scan on orders']),
      },
      {
        title: 'loops: multiply before you judge',
        body: `<p>The customers scan shows <code>actual time=0.004..0.004 rows=1.00 loops=10</code>. With <em>loops</em> above 1, time and rows are averages per run. Multiply by loops for the total: 10 rows and 0.04 ms.</p>
<p>This is the number people misread most. A node at 0.01 ms with <code>loops=100000</code> costs a full second. That is also why PostgreSQL 18 prints rows with decimals: an average such as 0.33 rows per loop used to be rounded to 0.</p>`,
        code: `--         ->  Index Scan using customers_pkey on customers c
--               (cost=0.29..8.30 rows=1 width=18)
--               (actual time=0.004..0.004 rows=1.00 loops=10)
--               Index Cond: (id = o.customer_id)
-- total: 10 × 1.00 rows, 10 × 0.004 ms`,
        ask: {
          kind: 'choose',
          prompt: 'The customers scan shows <code>rows=1.00 loops=10</code>. How many rows did it return in all?',
          options: ['1', '10', '100'],
          answer: 1,
          explain:
            'With <code>loops</code> above 1, <code>rows</code> is an average per run, so the total is 1 × 10 = 10 rows.',
        },
        blocks: nodes({ ran: true, focus: ['inner'], innerLabel: 'Index Scan · customers ×10' }),
        links: flow,
        rows: ran(['Index Scan on customers']),
      },
      {
        title: 'Compare the guess with the truth',
        body: `<p>Now set each node's estimated rows next to its actual rows times loops. Here they agree: 10 and 10 for the orders scan, 1 and 1 per loop for the customers scan.</p>
<p>When they differ by 10 times or more, look at that node first. The planner chose every node above it for the wrong number of rows, so the error spreads upward. The usual causes are stale statistics, or two conditions on columns that move together.</p>`,
        code: `-- read each node as: estimated rows → actual rows × loops
-- Index Scan using orders_pkey     rows=10 → rows=10.00 loops=1
-- Index Scan using customers_pkey  rows=1  → rows=1.00  loops=10`,
        blocks: nodes({ ran: true, focus: ['outer', 'inner'] }),
        links: flow,
        rows: ran(),
      },
      {
        title: 'BUFFERS: pages touched',
        body: `<p>The <code>Buffers</code> line counts 8 KB pages. <code>shared hit</code> pages were already in PostgreSQL's own cache; <code>read</code> pages had to be fetched from the operating system, from its cache or from disk. A parent's count includes its children's: 4 for the orders scan plus 30 for the customers scan, 3 pages for each of 10 lookups, makes 34.</p>
<p>Since PostgreSQL 18, <code>ANALYZE</code> includes this line by itself. In 17 and earlier, write <code>EXPLAIN (ANALYZE, BUFFERS)</code>.</p>`,
        code: `EXPLAIN (ANALYZE, BUFFERS) ${QUERY}
-- Sort ...  Buffers: shared hit=34
--   ->  Nested Loop ...  Buffers: shared hit=34
--         ->  Index Scan using orders_pkey ...  Buffers: shared hit=4
--         ->  Index Scan using customers_pkey ...  Buffers: shared hit=30
-- Planning Time: 0.210 ms
-- Execution Time: 0.098 ms`,
        blocks: nodes({ ran: true, focus: ['sort', 'loop', 'outer', 'inner'] }),
        links: flow,
        rows: [
          row(['Sort', 'includes children', 'shared hit=34', '0.072'], 'live', 'ran'),
          row(['Nested Loop', 'includes children', 'shared hit=34', '0.054'], 'live', 'ran'),
          row(['Index Scan on orders', '3 index + 1 heap', 'shared hit=4', '0.011'], 'live', 'ran'),
          row(['Index Scan on customers', '10 × (2 index + 1 heap)', 'shared hit=30', '0.004 × 10'], 'live', 'ran'),
        ],
      },
    ],
  },
  takeaways: [
    'A plan is a tree: indented nodes are children, rows flow upward, and you read it from the most indented node out.',
    'cost=startup..total and rows are estimates in arbitrary units; actual time, rows and loops are what happened when the query ran.',
    'With loops above 1, actual time and rows are per-run averages: multiply by loops.',
    'A large gap between estimated and actual rows marks where the plan went wrong. Buffers show how many pages each node touched, children included.',
  ],
  further: [
    { label: 'Using EXPLAIN', href: 'https://www.postgresql.org/docs/current/using-explain.html' },
    { label: 'EXPLAIN reference', href: 'https://www.postgresql.org/docs/current/sql-explain.html' },
    {
      label: 'Planner cost constants',
      href: 'https://www.postgresql.org/docs/current/runtime-config-query.html#RUNTIME-CONFIG-QUERY-CONSTANTS',
    },
    {
      label: 'PostgreSQL 18 release notes: EXPLAIN changes',
      href: 'https://www.postgresql.org/docs/18/release-18.html',
    },
  ],
};
