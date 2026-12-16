import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: customers (back floor) and orders (front floor, each labelled with its customer). A customer the
 * query returns is focused; one it leaves out turns grey. Arrows show the matching the plan does: a semi
 * join stops at the first order it finds. Order 4 has no customer (NULL) and only appears for the NOT IN trap.
 */

const CUST_Y = 0;
const ORD_Y = 3;
const ORD_X = 1;
const CUSTOMERS = ['c1', 'c2', 'c3', 'c4'];
/** Order n belongs to ORDERS[n - 1]; null is a guest order with no customer. */
const ORDERS: (string | null)[] = ['c1', 'c1', 'c2', null];

type Pick = 'in' | 'out' | 'plain';
const customers = (picks: Partial<Record<string, Pick>> = {}): Block[] =>
  CUSTOMERS.map((c, i) => {
    const p = picks[c] ?? 'plain';
    return tup(c, i + 1, p === 'out' ? 'neutral' : 'chunk', c, { y0: CUST_Y, focus: p === 'in' });
  });
const orders = (count = 3, focus: number[] = []): Block[] =>
  ORDERS.slice(0, count).map((c, i) =>
    tup(`o${i + 1}`, i + 1, c ? 'live' : 'new', c ?? 'null', { x0: ORD_X, y0: ORD_Y, focus: focus.includes(i + 1) }),
  );
const match = (o: number, c: string): Link => ({ id: `o${o}-${c}`, from: `o${o}`, to: c, kind: 'points' });

const res = (c: string, why: string, state: InspectorRow['state'], label: string) => row([c, why], state, label);

export const lesson: Lesson = {
  slug: 'subqueries',
  module: 'queries',
  title: 'How a subquery becomes a join',
  summary:
    'IN, EXISTS and subqueries in FROM look like nested loops in the SQL, but the planner rewrites most of them into ordinary joins first. Watch IN and EXISTS turn into a semi join, NOT EXISTS into an anti join, and see why NOT IN with one NULL returns nothing at all.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Three ways to join two tables', 'Reading EXPLAIN ANALYZE line by line'],
  scene: {
    floors: [
      { x: 0, y: CUST_Y, cols: 4, rows: 1, numbers: false, label: 'customers' },
      { x: ORD_X, y: ORD_Y, cols: 4, rows: 1, numbers: false, label: 'orders · label = customer_id' },
    ],
    legend: [
      { kind: 'chunk', label: 'customer' },
      { kind: 'live', label: 'order' },
      { kind: 'new', label: 'order with NULL customer' },
      { kind: 'neutral', label: 'not in the result' },
    ],
    inspector: {
      title: 'Result',
      hint: 'which customers the query returns, and why',
      columns: ['customer', 'why'],
    },
    steps: [
      {
        title: 'Customers who ordered something',
        body: `<p>Four customers, three orders: c1 ordered twice, c2 once, c3 and c4 never. The question "which customers have ordered?" can be written as a <code>JOIN</code>, but then c1 comes back twice, once per order, and you need <code>DISTINCT</code> to fold it.</p>
<p>Written with <code>IN</code> or <code>EXISTS</code>, each customer comes back at most once. It reads like "run the subquery for every customer". The planner does not do that.</p>`,
        code: `SELECT c.id FROM customers c JOIN orders o ON o.customer_id = c.id;
-- c1, c1, c2

SELECT id FROM customers
WHERE id IN (SELECT customer_id FROM orders);
-- c1, c2`,
        blocks: [...customers(), ...orders()],
        rows: [
          res('c1', '2 orders', 'live', 'ordered'),
          res('c2', '1 order', 'live', 'ordered'),
          res('c3', 'no orders', 'neutral', '—'),
          res('c4', 'no orders', 'neutral', '—'),
        ],
      },
      {
        title: 'IN becomes a semi join',
        body: `<p>Before planning, PostgreSQL rewrites an <code>IN (SELECT …)</code> in <code>WHERE</code> into a <em>semi join</em>: a join that returns each row of the left side once if at least one match exists, and stops looking after the first.</p>
<p>A semi join can use any join method from the joins lesson, so for big tables it is usually a hash join that reads <code>orders</code> once. c1 is found once, however many orders it has.</p>`,
        code: `EXPLAIN SELECT id FROM customers
WHERE id IN (SELECT customer_id FROM orders);
-- Hash Semi Join
--   Hash Cond: (customers.id = orders.customer_id)
--   -> Seq Scan on customers
--   -> Hash -> Seq Scan on orders`,
        blocks: [...customers({ c1: 'in', c2: 'in', c3: 'out', c4: 'out' }), ...orders(3, [1, 3])],
        links: [match(1, 'c1'), match(3, 'c2')],
        rows: [
          res('c1', 'first match: order 1, stop', 'live', 'returned'),
          res('c2', 'match: order 3', 'live', 'returned'),
          res('c3', 'no match', 'neutral', 'left out'),
          res('c4', 'no match', 'neutral', 'left out'),
        ],
      },
      {
        title: 'EXISTS gets the same plan',
        body: `<p>A correlated <code>EXISTS</code>, one that refers to the outer row, says the same thing: "keep this customer if some order points at it". PostgreSQL turns it into the same semi join, so the two forms usually run identically.</p>
<p>That settles an old argument: choose the form that reads best. What the subquery selects inside <code>EXISTS</code> does not matter either; <code>SELECT 1</code> is a convention, not a speed-up.</p>`,
        code: `EXPLAIN SELECT id FROM customers c
WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
-- Hash Semi Join
--   Hash Cond: (c.id = o.customer_id)`,
        blocks: [...customers({ c1: 'in', c2: 'in', c3: 'out', c4: 'out' }), ...orders(3, [1, 3])],
        links: [match(1, 'c1'), match(3, 'c2')],
        rows: [
          res('c1', 'EXISTS: order 1', 'live', 'returned'),
          res('c2', 'EXISTS: order 3', 'live', 'returned'),
          res('c3', 'none', 'neutral', 'left out'),
          res('c4', 'none', 'neutral', 'left out'),
        ],
      },
      {
        title: 'Subqueries in FROM are pulled up',
        body: `<p>A simple subquery in <code>FROM</code> is merged into the outer query, which the planner calls <em>pull-up</em>. Its tables join the outer join list, so the planner can choose the join order and push filters down as if you had written one flat query.</p>
<p>A subquery that uses aggregates, <code>GROUP BY</code>, <code>DISTINCT</code> or <code>LIMIT</code> cannot be merged. It is planned on its own and shows up as a separate step, often a Subquery Scan, in <code>EXPLAIN</code>.</p>`,
        code: `EXPLAIN SELECT c.id, big.total
FROM (SELECT * FROM orders WHERE total > 100) big
JOIN customers c ON c.id = big.customer_id;
-- one Hash Join of orders and customers: the subquery is gone

-- stays separate: has an aggregate
SELECT * FROM (SELECT customer_id, count(*) FROM orders GROUP BY 1) t;`,
        blocks: [...customers({ c1: 'in', c2: 'in' }), ...orders(3, [1, 2, 3])],
        links: [match(1, 'c1'), match(2, 'c1'), match(3, 'c2')],
        rows: [
          res('simple subquery', 'merged into the outer join', 'live', 'pulled up'),
          res('GROUP BY, DISTINCT, LIMIT…', 'planned separately', 'warning', 'kept'),
        ],
      },
      {
        title: 'NOT EXISTS becomes an anti join',
        ask: {
          kind: 'choose',
          prompt:
            'To find customers who never ordered, you write <code>NOT EXISTS</code> with the same subquery. Which kind of join does PostgreSQL turn it into?',
          options: ['A semi join', 'An anti join', 'A full outer join'],
          answer: 1,
          explain:
            'An anti join returns each left row for which no match exists, which is exactly what <code>NOT EXISTS</code> asks.',
        },
        body: `<p>The opposite question, "customers who never ordered", is <code>NOT EXISTS</code>. PostgreSQL turns it into an <em>anti join</em>: return each left row for which no match exists.</p>
<p>Again any join method works, so it scales like a normal join. The result is c3 and c4. <code>NOT EXISTS</code> also treats NULLs the way people expect: an order without a customer simply never matches anyone, as the next step shows by contrast.</p>`,
        code: `EXPLAIN SELECT id FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
-- Hash Anti Join
--   Hash Cond: (c.id = o.customer_id)
-- result: c3, c4`,
        blocks: [...customers({ c1: 'out', c2: 'out', c3: 'in', c4: 'in' }), ...orders(3)],
        rows: [
          res('c1', 'has orders', 'neutral', 'left out'),
          res('c2', 'has orders', 'neutral', 'left out'),
          res('c3', 'no order found', 'live', 'returned'),
          res('c4', 'no order found', 'live', 'returned'),
        ],
      },
      {
        title: 'NOT IN and a single NULL',
        ask: {
          kind: 'choose',
          prompt:
            'A guest checkout adds an order whose <code>customer_id</code> is NULL. What does <code>WHERE id NOT IN (SELECT customer_id FROM orders)</code> return now?',
          options: ['c3 and c4, as before', 'No rows at all', 'An error about the NULL'],
          answer: 1,
          explain:
            'Comparing with NULL gives unknown, so <code>NOT IN</code> is never true and <code>WHERE</code> keeps no row.',
        },
        body: `<p>A guest checkout adds order 4 with <code>customer_id</code> NULL. Now <code>NOT IN</code> returns nothing. For c3 it checks 3 ≠ 1, 3 ≠ 2 and 3 ≠ NULL. Comparing with NULL gives <em>unknown</em>, not true, so the whole <code>NOT IN</code> is unknown, and <code>WHERE</code> keeps only rows where it is true.</p>
<p>The docs put it plainly: if the subquery returns a NULL, the result of <code>NOT IN</code> is null, not true. <code>NOT EXISTS</code> still returns c3 and c4.</p>`,
        code: `INSERT INTO orders (customer_id, total) VALUES (NULL, 15);

SELECT id FROM customers
WHERE id NOT IN (SELECT customer_id FROM orders);
-- (0 rows)

SELECT id FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
-- c3, c4`,
        blocks: [...customers({ c1: 'out', c2: 'out', c3: 'out', c4: 'out' }), ...orders(4, [4])],
        rows: [res('c3', '3 ≠ 1, 3 ≠ 2, 3 ≠ NULL is unknown', 'warning', 'lost'), res('c4', 'same', 'warning', 'lost')],
      },
      {
        title: 'NOT IN is often slow, too',
        body: `<p>Because of that NULL rule, PostgreSQL 14 to 18 cannot turn <code>NOT IN</code> into an anti join. It runs as a filter that checks each outer row against the subquery's rows, hashed in memory when they fit in <code>work_mem</code>, and otherwise rescanned for every outer row.</p>
<p>PostgreSQL 19 can use an anti join when it can prove no NULLs are possible, for example on <code>NOT NULL</code> columns. On every version, <code>NOT EXISTS</code> is the safe choice.</p>`,
        code: `EXPLAIN SELECT id FROM customers
WHERE id NOT IN (SELECT customer_id FROM orders);
-- Seq Scan on customers
--   Filter: (NOT (hashed SubPlan 1))   (14 to 18)
--   SubPlan 1 -> Seq Scan on orders`,
        blocks: [...customers({ c3: 'out', c4: 'out', c1: 'out', c2: 'out' }), ...orders(4)],
        rows: [
          res('NOT IN', 'filter with a SubPlan; wrong with NULLs', 'warning', 'avoid'),
          res('NOT EXISTS', 'anti join; NULL-safe', 'live', 'use'),
        ],
      },
      {
        title: 'A subquery per row in SELECT',
        body: `<p>A correlated subquery in the <code>SELECT</code> list is different: PostgreSQL does not rewrite it. It runs once for every outer row, shown in the plan as a SubPlan. For 4 customers that is fine; for 4 million it is 4 million small queries.</p>
<p>The same answer as a join, grouped once, usually runs far faster, and <code>LATERAL</code> covers the cases a plain join cannot express, such as "the latest order per customer".</p>`,
        code: `-- runs the inner query once per customer
SELECT c.id, (SELECT count(*) FROM orders o WHERE o.customer_id = c.id)
FROM customers c;

-- one pass over orders
SELECT c.id, count(o.customer_id)
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id;`,
        blocks: [...customers({ c1: 'in', c2: 'in', c3: 'in', c4: 'in' }), ...orders(3)],
        links: [match(1, 'c1'), match(2, 'c1'), match(3, 'c2')],
        rows: [
          res('scalar subquery in SELECT', 'once per outer row (SubPlan)', 'warning', 'per row'),
          res('LEFT JOIN + GROUP BY', 'one join, one pass', 'live', 'set-based'),
        ],
      },
    ],
  },
  takeaways: [
    'IN (SELECT …) and EXISTS become semi joins, and NOT EXISTS becomes an anti join, so they can use hash, merge or nested loop joins like any other join.',
    'Simple subqueries in FROM are pulled up into the outer query; ones with aggregates, GROUP BY, DISTINCT or LIMIT are planned separately.',
    'NOT IN returns no rows as soon as the subquery yields a NULL, and before PostgreSQL 19 it cannot use an anti join. Prefer NOT EXISTS.',
    'A correlated subquery in the SELECT list runs once per outer row; rewrite heavy ones as a join or LATERAL.',
  ],
  further: [
    {
      label: 'Subquery expressions (IN, EXISTS, NOT IN)',
      href: 'https://www.postgresql.org/docs/current/functions-subquery.html',
    },
    {
      label: 'Planner README: pulling up subqueries (source tree)',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/optimizer/README',
    },
    { label: 'Using EXPLAIN', href: 'https://www.postgresql.org/docs/current/using-explain.html' },
  ],
};
