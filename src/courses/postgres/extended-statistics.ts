import type { Block, InspectorRow } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: two 4 × 4 grids, a window on cities 0–3 and zones 0–3 out of 100 each. The city grows along
 * x, the zone runs back along y (zone 0 at the front), so the real pairs, city = zone, lie on a line of
 * equal x + y and spread across the screen instead of stacking up. The left grid holds the real number
 * of rows for each (city, zone) pair; the right grid holds what the planner expects for the same pair.
 *
 * The data and every estimate are the example in the docs, "Multivariate Statistics Examples"
 * (table t (a, b) there; shipments (city, zone) here).
 */

const REAL_X = 0;
const PLAN_X = 5;
const N = 4;
const RANGE = [0, 1, 2, 3];

const cell = (
  grid: 'real' | 'plan',
  city: number,
  zone: number,
  kind: Block['kind'],
  label: string,
  focus = false,
): Block => ({
  id: `${grid}-${city}-${zone}`,
  x: (grid === 'real' ? REAL_X : PLAN_X) + city + 0.14,
  y: N - 1 - zone + 0.14,
  kind,
  label,
  focus,
});

type Pair = [number, number];
const has = (pairs: Pair[], c: number, z: number) => pairs.some(([pc, pz]) => pc === c && pz === z);

const real = (focus: Pair[] = []): Block[] => RANGE.map((c) => cell('real', c, c, 'live', '100', has(focus, c, c)));

/** The planner's estimate for every pair in the window, as a function of (city, zone). */
const plan = (estimate: (c: number, z: number) => string, focus: Pair[] = []): Block[] =>
  RANGE.flatMap((c) => RANGE.map((z) => cell('plan', c, z, 'snapshot', estimate(c, z), has(focus, c, z))));

const independent = () => '1';
const dependent = () => '100';
const fromMcv = (c: number, z: number) => (c === z ? '100' : '1');

const q = (query: string, estimate: string, actual: string, ok: boolean): InspectorRow =>
  row([query, estimate, actual], ok ? 'live' : 'warning', ok ? 'close' : 'off');

const SAME = 'city = 1 AND zone = 1';
const OTHER = 'city = 1 AND zone = 2';

export const lesson: Lesson = {
  slug: 'extended-statistics',
  module: 'planner',
  title: 'When the guess is wrong',
  summary:
    'The planner treats every column as unrelated to every other, so for two columns that move together it can guess 1 row when 100 come back. Watch the error appear, then fix it with statistics on the pair of columns. These are extended statistics.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['How PostgreSQL guesses row counts', 'Reading EXPLAIN ANALYZE line by line'],
  scene: {
    floors: [
      { x: REAL_X, y: 0, cols: N, rows: N, numbers: false, label: 'real rows · city × zone' },
      { x: PLAN_X, y: 0, cols: N, rows: N, numbers: false, label: 'planner expects' },
    ],
    legend: [
      { kind: 'live', label: 'rows that exist' },
      { kind: 'snapshot', label: 'rows the planner expects' },
    ],
    inspector: {
      title: 'Estimate against reality',
      hint: 'numbers from the docs example; cities and zones 0–99, the stage shows 0–3',
      columns: ['WHERE', 'estimated rows', 'actual rows'],
    },
    steps: [
      {
        title: 'Two columns that move together',
        body: `<p>A <code>shipments</code> table has 10,000 rows spread over 100 cities, 100 rows per city. Each city lies in exactly one delivery zone; to keep it simple, zone 7 holds city 7 and nothing else.</p>
<p>The left grid shows real rows for cities 0–3 and zones 0–3: 100 on each matching pair, none anywhere else. Knowing the city tells you the zone. The planner does not know that yet.</p>`,
        code: `CREATE TABLE shipments (city int, zone int);
INSERT INTO shipments
SELECT i % 100, i % 100 FROM generate_series(1, 10000) s(i);
ANALYZE shipments;`,
        blocks: real(RANGE.map((c): Pair => [c, c])),
        rows: [row(['(whole table)', '10,000', '10,000'], 'live', 'close')],
      },
      {
        title: 'One column alone is right',
        body: `<p>For a single condition the statistics from the previous lessons work well. <code>city</code> has 100 distinct values, each about 1% of the rows, so <code>WHERE city = 1</code> is estimated at 1% of 10,000: 100 rows. That is exactly right, and the same holds for <code>zone</code>.</p>
<p>These statistics are kept per column. Nothing in <code>pg_stats</code> describes how two columns relate to each other.</p>`,
        code: `EXPLAIN (ANALYZE, TIMING OFF) SELECT * FROM shipments WHERE city = 1;
-- Seq Scan on shipments  (cost=... rows=100 ...)
--   (actual rows=100.00 loops=1)`,
        blocks: real([[1, 1]]),
        rows: [q('city = 1', '100', '100', true), q('zone = 1', '100', '100', true)],
      },
      {
        title: 'AND assumes no connection',
        body: `<p>For <code>WHERE city = 1 AND zone = 1</code> the planner multiplies the two fractions: 1% × 1% = 0.01%, which is 1 row out of 10,000. That rule assumes the columns are <em>independent</em>: that any city is as likely in any zone.</p>
<p>The right grid shows the planner's picture: every pair of city and zone gets the same single row. The real answer is 100 rows, 100 times more.</p>`,
        code: `EXPLAIN (ANALYZE, TIMING OFF)
SELECT * FROM shipments WHERE city = 1 AND zone = 1;
-- Seq Scan on shipments  (cost=... rows=1 ...)
--   (actual rows=100.00 loops=1)`,
        ask: {
          kind: 'choose',
          prompt:
            'Each city and each zone is 1% of the 10,000 rows. What does the planner estimate for <code>city = 1 AND zone = 1</code>?',
          options: ['100 rows', '1 row', '10,000 rows'],
          answer: 1,
          explain: 'It multiplies the two fractions, 1% × 1%, which is 0.01% of 10,000 rows: 1 row.',
        },
        blocks: [...real([[1, 1]]), ...plan(independent, [[1, 1]])],
        rows: [q(SAME, '1', '100', false)],
      },
      {
        title: 'Why 1 instead of 100 hurts',
        body: `<p>An error of 100 times sounds abstract, but plans are chosen by it. Expecting 1 row, the planner may put this scan on the outer side of a nested loop. If it is really 100,000 rows, the inner side runs 100,000 times instead of once.</p>
<p>The error also spreads upward: every node above this one is planned for 1 row. In <code>EXPLAIN ANALYZE</code>, the lowest node where <code>rows</code> estimated and actual part ways is where to start.</p>`,
        code: `-- estimate and actual, side by side
-- Seq Scan on shipments  (... rows=1 ...)  (actual rows=100.00 loops=1)
--   Filter: ((city = 1) AND (zone = 1))`,
        blocks: [
          ...real(RANGE.map((c): Pair => [c, c])),
          ...plan(
            independent,
            RANGE.map((c): Pair => [c, c]),
          ),
        ],
        rows: RANGE.map((c) => q(`city = ${c} AND zone = ${c}`, '1', '100', false)),
      },
      {
        title: 'Teach it: functional dependencies',
        body: `<p><code>CREATE STATISTICS</code> asks <code>ANALYZE</code> to study several columns together. With the <code>dependencies</code> kind it measures how much one column decides another, from 0 to 1. Here city decides zone completely, and zone decides city: both <em>functional dependencies</em> have degree 1.</p>
<p>Now the planner treats <code>zone = 1</code> as adding nothing once <code>city = 1</code> is known. The estimate becomes 100, which is right.</p>`,
        code: `CREATE STATISTICS shipments_dep (dependencies) ON city, zone FROM shipments;
ANALYZE shipments;

SELECT dependencies FROM pg_stats_ext WHERE statistics_name = 'shipments_dep';
-- column 1 => column 2 and 2 => 1, both degree 1.0
-- (PostgreSQL 19 prints this as JSON; 18 and earlier as {"1 => 2": 1.000000, ...})

EXPLAIN SELECT * FROM shipments WHERE city = 1 AND zone = 1;  -- rows=100`,
        ask: {
          kind: 'choose',
          prompt:
            'After <code>CREATE STATISTICS … (dependencies) ON city, zone</code> and <code>ANALYZE</code>, what does the planner estimate for <code>city = 1 AND zone = 1</code>?',
          options: ['1 row, as before', '100 rows', '10,000 rows'],
          answer: 1,
          explain:
            'The planner now knows that city decides zone, so the second condition removes no rows and the estimate is the 100 rows for the city.',
        },
        blocks: [...real([[1, 1]]), ...plan(dependent, [[1, 1]])],
        rows: [q(SAME, '100', '100', true)],
      },
      {
        title: 'Dependencies cannot say "never"',
        body: `<p>A dependency only says "the second condition adds nothing". It cannot tell that a pair is impossible. Ask for city 1 in zone 2 and the planner still expects 100 rows; the real answer is 0.</p>
<p>The docs state the assumption plainly: conditions on dependent columns are taken to be compatible. That is often true, for example when an application only offers matching city and zone values. When it is not, dependencies alone mislead.</p>`,
        code: `EXPLAIN (ANALYZE, TIMING OFF)
SELECT * FROM shipments WHERE city = 1 AND zone = 2;
-- rows=100 ... actual rows=0.00`,
        blocks: [
          ...real(),
          ...plan(dependent, [
            [1, 2],
            [1, 0],
            [1, 3],
          ]),
        ],
        rows: [q(SAME, '100', '100', true), q(OTHER, '100', '0', false)],
      },
      {
        title: 'MCV lists remember real pairs',
        body: `<p>The <code>mcv</code> kind keeps a <em>multivariate most-common-values list</em>: the most common combinations of the columns, with how often each appears. Here that is all 100 real pairs, each at 1% of the rows.</p>
<p>A pair on the list gets its own frequency: city 1 in zone 1 is 100 rows. A pair missing from the list gets only a small leftover share, so city 1 in zone 2 is estimated at 1 row, against 0 real ones. Close enough to plan well.</p>`,
        code: `CREATE STATISTICS shipments_mcv (mcv) ON city, zone FROM shipments;
ANALYZE shipments;

EXPLAIN SELECT * FROM shipments WHERE city = 1 AND zone = 1;  -- rows=100
EXPLAIN SELECT * FROM shipments WHERE city = 1 AND zone = 2;  -- rows=1`,
        blocks: [
          ...real(),
          ...plan(fromMcv, [
            [1, 1],
            [1, 2],
          ]),
        ],
        rows: [q(SAME, '100', '100', true), q(OTHER, '1', '0', true)],
      },
      {
        title: 'GROUP BY needs ndistinct',
        body: `<p>Grouping has the same blind spot. For <code>GROUP BY city, zone</code> the planner multiplies the distinct counts, 100 × 100 = 10,000 groups, then caps the guess at a tenth of the table: 1,000. There are only 100 groups.</p>
<p>The <code>ndistinct</code> kind stores the real number of distinct combinations, and the estimate drops to 100. Leave out the kind list and <code>CREATE STATISTICS</code> builds every kind at once.</p>`,
        code: `EXPLAIN SELECT city, zone, count(*) FROM shipments GROUP BY city, zone;
-- HashAggregate  (... rows=1000 ...)

CREATE STATISTICS shipments_nd (ndistinct) ON city, zone FROM shipments;
ANALYZE shipments;
-- HashAggregate  (... rows=100 ...)`,
        blocks: [
          ...real(RANGE.map((c): Pair => [c, c])),
          ...plan(
            fromMcv,
            RANGE.map((c): Pair => [c, c]),
          ),
        ],
        rows: [
          row(['GROUP BY city, zone (before)', '1,000 groups', '100 groups'], 'warning', 'off'),
          row(['GROUP BY city, zone (ndistinct)', '100 groups', '100 groups'], 'live', 'close'),
        ],
      },
    ],
  },
  takeaways: [
    'The planner multiplies the selectivity of conditions joined by AND, which assumes the columns are independent. For correlated columns, such as city and ZIP code, the estimate can be far too low.',
    'CREATE STATISTICS on a group of columns, followed by ANALYZE, gives the planner statistics about the combination.',
    'dependencies fixes compatible conditions but assumes every combination exists; mcv remembers which combinations really occur; ndistinct fixes GROUP BY estimates.',
    'Look for the problem in EXPLAIN ANALYZE: the lowest node whose estimated rows differ from actual rows by 10 times or more.',
  ],
  further: [
    {
      label: 'Extended statistics (planner statistics)',
      href: 'https://www.postgresql.org/docs/current/planner-stats.html#PLANNER-STATS-EXTENDED',
    },
    {
      label: 'Multivariate statistics examples',
      href: 'https://www.postgresql.org/docs/current/multivariate-statistics-examples.html',
    },
    { label: 'CREATE STATISTICS', href: 'https://www.postgresql.org/docs/current/sql-createstatistics.html' },
    { label: 'The pg_stats_ext view', href: 'https://www.postgresql.org/docs/current/view-pg-stats-ext.html' },
  ],
};
