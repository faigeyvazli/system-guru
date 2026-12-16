import type { Block, InspectorRow } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: daily sales sorted the way WindowAgg reads them: one floor row per partition (back row North,
 * front row South), ordered by day from the left. Labels are amounts. For one current row (amber), the
 * rows in its window frame are orange; rows outside the frame are teal; the other partition is grey when
 * it does not take part. North has two sales on day 2, which are peers.
 */

interface Sale {
  id: string;
  region: 'N' | 'S';
  day: number;
  amount: number;
  x: number;
}
const SALES: Sale[] = [
  { id: 'n1', region: 'N', day: 1, amount: 40, x: 0 },
  { id: 'n2', region: 'N', day: 2, amount: 10, x: 1 },
  { id: 'n3', region: 'N', day: 2, amount: 30, x: 2 },
  { id: 'n4', region: 'N', day: 3, amount: 20, x: 3 },
  { id: 's1', region: 'S', day: 1, amount: 50, x: 0 },
  { id: 's2', region: 'S', day: 2, amount: 25, x: 1 },
  { id: 's3', region: 'S', day: 3, amount: 15, x: 2 },
];

const stage = (opts: { current?: string; frame?: string[]; dim?: 'N' | 'S'; focus?: string[] } = {}): Block[] =>
  SALES.map((s) => {
    const kind: Block['kind'] =
      s.id === opts.current ? 'new' : opts.frame?.includes(s.id) ? 'key' : opts.dim === s.region ? 'neutral' : 'live';
    return {
      id: s.id,
      x: s.x + 0.14,
      y: (s.region === 'N' ? 0 : 1) + 0.14,
      kind,
      label: String(s.amount),
      focus: opts.focus?.includes(s.id),
    };
  });

const r = (id: string, result: string, state: InspectorRow['state'] = 'neutral', label = 'row') => {
  const s = SALES.find((x) => x.id === id)!;
  return row([`${s.region === 'N' ? 'North' : 'South'} · day ${s.day} · ${s.amount}`, result], state, label);
};

export const lesson: Lesson = {
  slug: 'window-functions',
  module: 'queries',
  title: 'How window functions see neighbouring rows',
  summary:
    'A window function computes over a set of rows related to the current one, without collapsing them into one. Watch PostgreSQL sort the rows into partitions, slide a frame along them, trip over ties, and stop early for top-N queries. These are window functions and window frames.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19 (early stop since 15)',
  prerequisites: ['Reading EXPLAIN ANALYZE line by line'],
  scene: {
    floors: [
      // One row per partition: the row labels on the slab's right face name them.
      { x: 0, y: 0, cols: 4, rows: 2, label: 'sales by region', rowLabels: ['North', 'South'] },
    ],
    legend: [
      { kind: 'new', label: 'current row' },
      { kind: 'key', label: 'in its window frame' },
      { kind: 'live', label: 'other rows' },
      { kind: 'neutral', label: 'other partition' },
    ],
    inspector: {
      title: 'Window results',
      hint: 'amounts per region and day',
      columns: ['row', 'result'],
    },
    steps: [
      {
        title: 'Aggregates collapse, windows do not',
        body: `<p><code>sum(amount) … GROUP BY region</code> returns one row per region. Add <code>OVER (PARTITION BY region)</code> instead, and every sale keeps its own row, with its region's total next to it. That is a <em>window function</em>: it computes over a set of rows related to the current row, its window, without merging them.</p>
<p>North sold 100 in total, South 90. Every North row shows 100, every South row 90.</p>`,
        code: `SELECT region, sum(amount) FROM sales GROUP BY region;
-- North 100, South 90

SELECT region, day, amount,
       sum(amount) OVER (PARTITION BY region) AS region_total
FROM sales;`,
        blocks: stage({ focus: SALES.map((s) => s.id) }),
        rows: [
          r('n1', 'region_total 100'),
          r('n2', 'region_total 100'),
          r('s1', 'region_total 90'),
          r('s2', 'region_total 90'),
        ],
      },
      {
        title: 'Sorted, then walked once',
        body: `<p>The executor's <em>WindowAgg</em> node needs its input sorted by the <code>PARTITION BY</code> columns and then the <code>ORDER BY</code> columns. Usually a Sort node below it does that; an index on <code>(region, day)</code> can deliver rows already in order and save the sort.</p>
<p>Then WindowAgg reads the rows once, partition by partition, and restarts its calculation at each new partition. The stage shows the rows in that order.</p>`,
        code: `EXPLAIN SELECT region, day, amount,
       sum(amount) OVER (PARTITION BY region ORDER BY day)
FROM sales;
-- WindowAgg
--   -> Sort
--        Sort Key: region, day
--        -> Seq Scan on sales`,
        blocks: stage({ dim: 'S', focus: ['n1', 'n2', 'n3', 'n4'] }),
        rows: [
          r('n1', 'partition North, 1st'),
          r('n4', 'partition North, last'),
          r('s1', 'partition South starts: restart', 'warning', 'restart'),
        ],
      },
      {
        title: 'ORDER BY makes it running',
        body: `<p>Add <code>ORDER BY day</code> inside <code>OVER</code> and the sum becomes a running total. The rows a function sees for the current row are its <em>window frame</em>. With <code>ORDER BY</code>, the default frame runs from the start of the partition to the current row.</p>
<p>For North's day-3 sale, the frame is all four North rows: 100. Without <code>ORDER BY</code>, the frame is always the whole partition, which is why step 1 showed totals.</p>`,
        code: `SELECT region, day, amount,
       sum(amount) OVER (PARTITION BY region ORDER BY day) AS running
FROM sales;
-- North: 40, 80, 80, 100`,
        blocks: stage({ current: 'n4', frame: ['n1', 'n2', 'n3'], dim: 'S' }),
        rows: [
          r('n1', 'running 40'),
          r('n2', 'running 80'),
          r('n3', 'running 80'),
          r('n4', 'running 100', 'key', 'current'),
        ],
      },
      {
        title: 'Ties share the frame',
        ask: {
          kind: 'choose',
          prompt: 'In the running total, the two day-2 sales both show 80, although one is 10 and the other 30. Why?',
          options: [
            'PostgreSQL adds each of them to the total twice',
            'Rows with the same <code>ORDER BY</code> value count as the current row together',
            'The sort puts the 30 first and the 10 second',
          ],
          answer: 1,
          explain:
            'In the default <code>RANGE</code> frame, the current row includes its peers, so both day-2 rows see 40 + 10 + 30.',
        },
        body: `<p>Why do both day-2 sales show 80? The default frame is <code>RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW</code>, and in <code>RANGE</code> mode "current row" includes its <em>peers</em>: every row with the same <code>ORDER BY</code> value.</p>
<p>So for the 10 sold on day 2, the frame already contains the other day-2 sale, 30. Both rows get 40 + 10 + 30 = 80. A running total over data with ties jumps in steps, not row by row.</p>`,
        code: `-- default frame, written out:
sum(amount) OVER (PARTITION BY region ORDER BY day
                  RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
-- day 2 rows: 80 and 80`,
        blocks: stage({ current: 'n2', frame: ['n1', 'n3'], dim: 'S' }),
        rows: [r('n2', 'frame n1, n2 + peer n3 = 80', 'key', 'current'), r('n3', 'same peers = 80', 'key', 'peer')],
      },
      {
        title: 'ROWS counts rows instead',
        body: `<p>With <code>ROWS</code> instead of <code>RANGE</code>, the frame ends exactly at the current row and ignores peers. The day-2 rows now get 50 and 80, but which of the two comes first is not defined, so the values can swap between runs.</p>
<p>Add a column that makes the order unique, such as <code>id</code>, whenever you use <code>ROWS</code> for a running total.</p>`,
        code: `SELECT day, amount,
       sum(amount) OVER (PARTITION BY region ORDER BY day, id
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
FROM sales;
-- North: 40, 50, 80, 100`,
        blocks: stage({ current: 'n2', frame: ['n1'], dim: 'S' }),
        rows: [r('n2', 'ROWS: n1 + n2 = 50', 'key', 'current'), r('n3', 'ROWS: n1 + n2 + n3 = 80')],
      },
      {
        title: 'Moving windows',
        ask: {
          kind: 'pick',
          prompt:
            "Use <code>ROWS BETWEEN 2 PRECEDING AND CURRENT ROW</code> for North's last sale. Which North sale falls outside its frame?",
          answer: 'n1',
          explain: 'The frame holds the current row and the 2 rows before it, so the first North sale drops out.',
        },
        body: `<p>The frame does not have to start at the partition's beginning. <code>ROWS BETWEEN 2 PRECEDING AND CURRENT ROW</code> is a moving window of three rows. For North's last sale it covers 10, 30 and 20: 60.</p>
<p><code>GROUPS</code>, available since PostgreSQL 11, counts peer groups instead of rows, so "1 preceding" means the previous day with all its sales. <code>RANGE</code> with an offset, such as <code>INTERVAL '7 days' PRECEDING</code>, counts by value.</p>`,
        code: `SELECT day, amount,
       sum(amount) OVER (PARTITION BY region ORDER BY day, id
                         ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) AS last3
FROM sales;
-- North: 40, 50, 80, 60`,
        blocks: stage({ current: 'n4', frame: ['n2', 'n3'], dim: 'S' }),
        rows: [r('n4', '10 + 30 + 20 = 60', 'key', 'current'), r('n1', 'outside the frame now')],
      },
      {
        title: 'Some functions ignore the frame',
        body: `<p>Ranking functions such as <code>row_number()</code>, <code>rank()</code> and <code>dense_rank()</code>, and <code>lag()</code> and <code>lead()</code>, work on the whole partition and ignore the frame. <code>first_value()</code>, <code>last_value()</code> and aggregates use it.</p>
<p>That causes the classic surprise: <code>last_value(amount)</code> with the default frame returns the current row's own value, or its last peer's, because the frame ends there. Ask for the whole partition explicitly.</p>`,
        code: `SELECT day, amount,
  last_value(amount) OVER (PARTITION BY region ORDER BY day)  AS surprise,
  last_value(amount) OVER (PARTITION BY region ORDER BY day
    ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS last
FROM sales;
-- North day 1: surprise 40, last 20`,
        blocks: stage({ current: 'n1', frame: [], dim: 'S', focus: ['n4'] }),
        rows: [
          r('n1', 'last_value, default frame: 40', 'warning', 'surprise'),
          r('n4', 'last_value, full frame: 20', 'live', 'intended'),
        ],
      },
      {
        title: 'Top N per group stops early',
        body: `<p>"The two biggest sales per region" is a window function in a subquery and a filter outside it. Since PostgreSQL 15, the planner pushes that filter into WindowAgg as a <em>run condition</em> for <code>row_number()</code>, <code>rank()</code>, <code>dense_rank()</code> and <code>count()</code>: once a partition passes the limit, the rest of it is skipped.</p>
<p><code>EXPLAIN</code> shows it as <code>Run Condition</code>. Before 15, every row was numbered first and filtered afterwards.</p>`,
        code: `SELECT * FROM (
  SELECT region, amount,
         row_number() OVER (PARTITION BY region ORDER BY amount DESC) AS rn
  FROM sales
) t WHERE rn <= 2;
-- WindowAgg
--   Run Condition: (row_number() OVER (?) <= 2)`,
        blocks: stage({ focus: ['n1', 'n3', 's1', 's2'] }),
        rows: [
          r('n1', 'rn 1'),
          r('n3', 'rn 2'),
          r('s1', 'rn 1'),
          r('s2', 'rn 2'),
          r('n4', 'rn 3: partition stops here', 'neutral', 'skipped'),
        ],
      },
    ],
  },
  takeaways: [
    'A window function computes over rows related to the current row without collapsing them; PARTITION BY restarts it for each group.',
    'WindowAgg needs input sorted by the PARTITION BY and ORDER BY columns, from a Sort node or a matching index.',
    'With ORDER BY, the default frame is RANGE UNBOUNDED PRECEDING to CURRENT ROW, which includes peers; use ROWS with a unique order for row-by-row running totals.',
    'Ranking functions and lag/lead ignore the frame; last_value needs an explicit full frame. Since PostgreSQL 15, top-N filters on row_number() stop WindowAgg early.',
  ],
  further: [
    { label: 'Tutorial: window functions', href: 'https://www.postgresql.org/docs/current/tutorial-window.html' },
    {
      label: 'Window function calls and frames',
      href: 'https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS',
    },
    { label: 'Window functions reference', href: 'https://www.postgresql.org/docs/current/functions-window.html' },
  ],
};
