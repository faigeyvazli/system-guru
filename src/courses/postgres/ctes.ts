import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the orders table (front) and a floor for a materialized WITH result (back). When the CTE is
 * folded into the query, the back floor stays empty and the query reads orders directly; when it is
 * materialized, its rows are copied to the back floor first and read from there. Orders are labelled
 * with their customer; the one the outer query wants (customer 42) is "42".
 */

const CTE_Y = 0;
const ORD_Y = 3;
const N = 6;
const CUST = ['17', '42', '8', '23', '42', '5'];
const RECENT = [1, 2, 3, 4, 5]; // order 6 is older than a day

const orders = (focus: number[] = [], kinds: Partial<Record<number, Block['kind']>> = {}): Block[] =>
  CUST.map((c, i) => tup(`o${i + 1}`, i + 1, kinds[i + 1] ?? 'live', c, { y0: ORD_Y, focus: focus.includes(i + 1) }));
const cte = (rowsIn: number[], focus: number[] = []): Block[] =>
  rowsIn.map((n) => tup(`m${n}`, n, 'key', CUST[n - 1], { y0: CTE_Y, focus: focus.includes(n) }));
const copy = (ns: number[]): Link[] => ns.map((n) => ({ id: `copy${n}`, from: `o${n}`, to: `m${n}`, kind: 'points' }));

/** Step 1's first paragraph says the same under both values. */
const intro = `<p>A <em>common table expression</em>, or CTE, is the <code>WITH name AS (…)</code> part of a query: a subquery with a name, written before the query that uses it. Here <code>recent</code> is the orders of the last day, and the main query wants those of customer 42.</p>`;
const recentSql = `SELECT * FROM orders WHERE created_at > now() - interval '1 day'`;

const step = (what: string, rowsRead: string, state: InspectorRow['state'] = 'neutral', label = 'step') =>
  row([what, rowsRead], state, label);

export const lesson: Lesson = {
  slug: 'ctes',
  module: 'queries',
  title: 'When a CTE runs once and when it is folded in',
  summary:
    'A WITH query can be computed once and stored, or merged into the main query as if you had written a subquery. Watch which one PostgreSQL picks, how MATERIALIZED and NOT MATERIALIZED override it, and what changes when the WITH part writes data. These are common table expressions.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19 (inlining since 12)',
  prerequisites: ['How a subquery becomes a join'],
  scene: {
    floors: [
      { x: 0, y: CTE_Y, cols: N, rows: 1, numbers: false, label: 'WITH recent · materialized rows' },
      { x: 0, y: ORD_Y, cols: N, rows: 1, numbers: false, label: 'orders · label = customer_id' },
    ],
    legend: [
      { kind: 'live', label: 'order in the table' },
      { kind: 'key', label: 'row stored by the CTE' },
      { kind: 'dead', label: 'deleted' },
      { kind: 'new', label: 'written by the statement' },
    ],
    inspector: {
      title: 'What the query does',
      hint: 'with orders indexed on customer_id',
      columns: ['step', 'rows touched'],
    },
    whatIf: {
      label: 'CTE',
      options: ['no keyword', 'MATERIALIZED'],
      steps: {
        1: {
          title: 'A name for a subquery, kept apart',
          body: `${intro}
<p>This time the CTE is written <code>AS MATERIALIZED</code>, a keyword added in PostgreSQL 12. It asks for what many readers assume happens anyway: run the CTE first, keep its rows, then let the main query read them.</p>`,
          code: `WITH recent AS MATERIALIZED (
  ${recentSql}
)
SELECT * FROM recent WHERE customer_id = 42;`,
          blocks: [...orders()],
          rows: [step('orders', '6 rows, 5 from the last day'), step('wanted', 'customer 42, last day: 2 rows')],
        },
        2: {
          title: 'MATERIALIZED keeps it apart',
          body: `<p><code>MATERIALIZED</code> stops PostgreSQL from folding the CTE into the main query. The CTE is <em>materialized</em>: computed in full and stored as a temporary copy, which the main query then reads.</p>
<p>The filter <code>customer_id = 42</code> stays outside the CTE, so it cannot use the index on <code>customer_id</code>. Inside, PostgreSQL scans all six orders and stores the five from the last day. <code>EXPLAIN</code> shows the CTE as a plan of its own, read by a CTE Scan, the step that reads stored rows.</p>`,
          code: `EXPLAIN (COSTS OFF) WITH recent AS MATERIALIZED (
  ${recentSql}
) SELECT * FROM recent WHERE customer_id = 42;
-- CTE Scan on recent
--   Filter: (customer_id = 42)
--   CTE recent
--     ->  Seq Scan on orders
--           Filter: (created_at > (now() - '1 day'::interval))`,
          blocks: [...cte(RECENT, RECENT), ...orders(RECENT)],
          links: copy(RECENT),
          rows: [step('seq scan on orders', '6 read, 5 stored'), step('CTE', 'materialized: 5 rows', 'key', 'stored')],
        },
        3: {
          title: 'Filtered afterwards, as before 12',
          body: `<p>The CTE Scan reads the five stored rows and checks <code>customer_id = 42</code> on each: it keeps two and throws away three. <code>EXPLAIN ANALYZE</code>, which runs the query and reports real counts, prints those three as Rows Removed by Filter.</p>
<p>Up to PostgreSQL 11, every CTE ran this way, because none was ever folded in. <code>MATERIALIZED</code> brings that plan back for one CTE; PostgreSQL 11 itself rejects the keyword. On a big table it is the difference between an index lookup and a scan.</p>`,
          code: `EXPLAIN (ANALYZE, COSTS OFF) WITH recent AS MATERIALIZED (
  ${recentSql}
) SELECT * FROM recent WHERE customer_id = 42;
-- CTE Scan on recent (actual … rows=2 loops=1)   -- 18+: rows=2.00
--   Filter: (customer_id = 42)
--   Rows Removed by Filter: 3`,
          blocks: [...cte(RECENT, [2, 5]), ...orders()],
          links: copy(RECENT),
          rows: [
            step('compute recent', '6 read, 5 stored'),
            step('filter customer 42', '2 kept, 3 removed', 'warning', 'wasted'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'A name for a subquery',
        body: `${intro}
<p>Readers often assume the CTE runs first and the main query reads its result. Whether that happens depends on how the CTE is used, and on the version.</p>`,
        code: `WITH recent AS (
  SELECT * FROM orders WHERE created_at > now() - interval '1 day'
)
SELECT * FROM recent WHERE customer_id = 42;`,
        blocks: [...orders()],
        rows: [step('orders', '6 rows, 5 from the last day'), step('wanted', 'customer 42, last day: 2 rows')],
      },
      {
        title: 'Folded in, like a subquery',
        body: `<p>Since PostgreSQL 12, a CTE that is not recursive, has no side effects and is referenced only once is folded into the main query, or <em>inlined</em>. The planner then sees one query and pushes <code>customer_id = 42</code> into the scan of <code>orders</code>.</p>
<p>With an index on <code>customer_id</code>, it reads just the two matching orders. <code>EXPLAIN</code> shows no trace of the CTE.</p>`,
        code: `EXPLAIN WITH recent AS (
  SELECT * FROM orders WHERE created_at > now() - interval '1 day'
) SELECT * FROM recent WHERE customer_id = 42;
-- Index Scan using orders_customer_id_idx on orders
--   Index Cond: (customer_id = 42)
--   Filter: (created_at > (now() - '1 day'::interval))`,
        blocks: [...cte([]), ...orders([2, 5])],
        rows: [step('index scan on orders', '2 rows'), step('CTE', 'folded in, nothing stored', 'live', 'inlined')],
      },
      {
        title: 'Before 12: always computed first',
        body: `<p>Up to PostgreSQL 11, every CTE was <em>materialized</em>: computed in full and stored, then read by the main query. Filters from outside could not reach into it, which made CTEs an optimization fence.</p>
<p>Here that means reading all five recent orders into the CTE's storage, then throwing away the three that belong to other customers. On a big table that is the difference between an index lookup and a scan.</p>`,
        code: `-- PostgreSQL 11 and earlier, or with MATERIALIZED:
-- CTE Scan on recent
--   Filter: (customer_id = 42)
--   CTE recent
--     ->  Seq Scan on orders
--          Filter: (created_at > ...)`,
        blocks: [...cte(RECENT, [2, 5]), ...orders([1, 2, 3, 4, 5])],
        links: copy(RECENT),
        rows: [
          step('compute recent', '5 rows stored'),
          step('filter customer 42', '2 kept, 3 discarded', 'warning', 'wasted'),
        ],
      },
      {
        title: 'Used twice, computed once',
        ask: {
          kind: 'choose',
          prompt:
            'The main query now joins <code>recent</code> to itself, so it refers to the CTE twice. What does PostgreSQL do by default?',
          options: [
            'Folds it into the query and runs the subquery twice',
            'Computes it once, stores the rows and reads them twice',
            'Refuses to run until you add <code>MATERIALIZED</code>',
          ],
          answer: 1,
          explain: 'A CTE used more than once is materialized by default: computed once and read from the stored rows.',
        },
        body: `<p>When the main query refers to the CTE more than once, PostgreSQL materializes it by default even today: it computes the rows once and reads them twice, rather than running the subquery twice.</p>
<p>That is often what you want when the CTE is expensive. It also means filters on each reference cannot use the base table's indexes, because they are applied to the stored rows.</p>`,
        code: `WITH recent AS (
  SELECT * FROM orders WHERE created_at > now() - interval '1 day'
)
SELECT a.id, b.id FROM recent a JOIN recent b
  ON a.customer_id = b.customer_id AND a.id < b.id;
-- CTE recent computed once, read by two CTE Scans`,
        blocks: [...cte(RECENT, [1, 2, 3, 4, 5]), ...orders()],
        links: copy(RECENT),
        rows: [
          step('compute recent', '5 rows stored once', 'live', 'once'),
          step('two CTE Scans', 'each reads the 5 stored rows'),
        ],
      },
      {
        title: 'MATERIALIZED and NOT MATERIALIZED',
        body: `<p>You can decide yourself. <code>AS MATERIALIZED</code> forces the CTE to be computed separately, useful to run an expensive or volatile function once, or to keep the planner from merging it. <code>AS NOT MATERIALIZED</code> forces it to be folded in, even when referenced twice; then it may be computed twice.</p>
<p><code>NOT MATERIALIZED</code> is ignored for recursive CTEs and ones with side effects, which are always computed separately.</p>`,
        code: `WITH recent AS MATERIALIZED (
  SELECT * FROM orders WHERE created_at > now() - interval '1 day'
) SELECT * FROM recent WHERE customer_id = 42;   -- fence on purpose

WITH recent AS NOT MATERIALIZED (...)             -- always inline
SELECT ...;`,
        blocks: [...cte(RECENT, [2, 5]), ...orders()],
        links: copy(RECENT),
        rows: [
          step('MATERIALIZED', 'computed once, stored', 'key', 'force'),
          step('NOT MATERIALIZED', 'merged into the query', 'live', 'force'),
        ],
      },
      {
        title: 'A CTE that writes runs exactly once',
        ask: {
          kind: 'choose',
          prompt:
            'A <code>WITH</code> query holds a <code>DELETE … RETURNING</code>, and the main query reads only some of its output. How much of the <code>DELETE</code> runs?',
          options: [
            'It is folded into the main query and stops when the main query stops reading',
            'It runs exactly once and always to completion',
            'It runs once for every row the main query reads',
          ],
          answer: 1,
          explain:
            'A statement that writes is never folded in: it runs exactly once, to completion, whatever the main query reads.',
        },
        body: `<p>A CTE can contain <code>INSERT</code>, <code>UPDATE</code> or <code>DELETE</code> with <code>RETURNING</code>. Such a statement is never folded in: it runs exactly once and always to completion, whether or not the main query reads all of its output.</p>
<p>That makes a move in one statement: delete old orders and insert the deleted rows into an archive table, atomically. The archive insert receives exactly the rows the delete removed, nothing more and nothing less.</p>`,
        code: `WITH moved AS (
  DELETE FROM orders
  WHERE created_at <= now() - interval '1 day'
  RETURNING *
)
INSERT INTO orders_archive SELECT * FROM moved;`,
        blocks: [...cte([6], [6]), ...orders([6], { 6: 'dead' })],
        links: copy([6]),
        rows: [
          step('DELETE … RETURNING', 'order 6 deleted, returned', 'dead', 'moved'),
          step('INSERT INTO orders_archive', 'order 6 inserted', 'new', 'written'),
        ],
      },
      {
        title: 'One snapshot for every part',
        body: `<p>All parts of a statement with writing CTEs run with the same snapshot, the one taken when the statement started. So they cannot see each other's changes: the main query reads the table as it was before the CTE's <code>UPDATE</code>.</p>
<p>To see the new values, take them from the CTE's <code>RETURNING</code> output instead of reading the table again. Two CTEs that change the same row in one statement give unpredictable results; avoid it.</p>`,
        code: `WITH bumped AS (
  UPDATE orders SET total = total + 1 WHERE customer_id = 42
  RETURNING id, total
)
SELECT o.total AS before, b.total AS after
FROM orders o JOIN bumped b USING (id);
-- before: old value (same snapshot), after: from RETURNING`,
        blocks: [...cte([2, 5], [2, 5]), ...orders([2, 5], { 2: 'new', 5: 'new' })],
        links: copy([2, 5]),
        rows: [
          step('main query reads orders', 'old totals (statement snapshot)'),
          step('bumped (RETURNING)', 'new totals', 'new', 'returned'),
        ],
      },
    ],
  },
  takeaways: [
    'Since PostgreSQL 12, a non-recursive, side-effect-free CTE referenced once is folded into the main query, so filters and indexes work through it.',
    "A CTE referenced more than once is materialized by default: computed once, stored, then read; filters outside cannot use the base table's indexes.",
    'AS MATERIALIZED and AS NOT MATERIALIZED override the default; recursive and data-modifying CTEs are always computed separately.',
    'Data-modifying CTEs run exactly once, all parts share one snapshot, and their new values are visible only through RETURNING.',
  ],
  further: [
    {
      label: 'WITH queries (common table expressions)',
      href: 'https://www.postgresql.org/docs/current/queries-with.html',
    },
    { label: 'SELECT: the WITH clause', href: 'https://www.postgresql.org/docs/current/sql-select.html#SQL-WITH' },
    { label: 'PostgreSQL 12 release notes: CTE inlining', href: 'https://www.postgresql.org/docs/release/12.0/' },
    { label: 'Using EXPLAIN', href: 'https://www.postgresql.org/docs/current/using-explain.html' },
  ],
};
