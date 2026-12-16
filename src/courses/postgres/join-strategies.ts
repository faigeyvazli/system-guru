import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage, back to front: customers, the hash table (one tile per bucket) and orders. Building the hash
 * table points forward from customers; probing points back from orders, so the two never cross.
 * Six orders and four customers stand in for 1,000,000 and 10,000. An order is labelled with the
 * customer it belongs to. For the merge join the orders glide into customer order; ids stay the same.
 */

const CUST_Y = 0;
const HASH_X = 1;
const HASH_Y = 3;
const ORD_X = 1;
const ORD_Y = 6;

const CUSTOMERS = ['c1', 'c2', 'c3', 'c4'];
/** Order n belongs to customer ORDERS[n - 1]. */
const ORDERS = ['c2', 'c1', 'c4', 'c2', 'c3', 'c1'];
/** Hash bucket (tile) of each customer key. */
const BUCKET: Record<string, number> = { c3: 1, c1: 2, c4: 3, c2: 4 };
/** Tile of each order once sorted by customer. */
const SORTED: Record<number, number> = { 2: 1, 6: 2, 1: 3, 4: 4, 5: 5, 3: 6 };

const customers = (focus: string[] = []): Block[] =>
  CUSTOMERS.map((c, i) => tup(c, i + 1, 'chunk', c, { y0: CUST_Y, focus: focus.includes(c) }));

const orders = (opts: { focus?: number[]; sorted?: boolean } = {}): Block[] =>
  ORDERS.map((c, i) => {
    const n = i + 1;
    return tup(`o${n}`, opts.sorted ? SORTED[n] : n, 'live', c, {
      x0: ORD_X,
      y0: ORD_Y,
      focus: opts.focus?.includes(n),
    });
  });

const hashTable = (opts: { focus?: string[]; spilled?: string[] } = {}): Block[] =>
  CUSTOMERS.map((c) =>
    tup(`h${c}`, BUCKET[c], opts.spilled?.includes(c) ? 'neutral' : 'key', c, {
      x0: HASH_X,
      y0: HASH_Y,
      focus: opts.focus?.includes(c),
    }),
  );

const link = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});
const orderOf = (n: number) => ORDERS[n - 1];

const io = (what: string, stage: string, real: string, state: InspectorRow['state'], label: string) =>
  row([what, stage, real], state, label);

export const lesson: Lesson = {
  slug: 'join-strategies',
  module: 'planner',
  title: 'Three ways to join two tables',
  summary:
    'Matching 1,000,000 orders to 10,000 customers can mean 10 billion comparisons or about a million. Watch PostgreSQL loop, hash and merge the same two tables, and see what each method needs. These are nested loop, hash and merge joins.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['How an index finds a row in 3 hops', 'How PostgreSQL guesses row counts'],
  scene: {
    floors: [
      { x: 0, y: CUST_Y, cols: 4, rows: 1, numbers: false, label: 'customers' },
      { x: HASH_X, y: HASH_Y, cols: 4, rows: 1, label: 'hash table · buckets' },
      { x: ORD_X, y: ORD_Y, cols: 6, rows: 1, numbers: false, label: 'orders · label = customer' },
    ],
    legend: [
      { kind: 'live', label: 'order' },
      { kind: 'chunk', label: 'customer' },
      { kind: 'key', label: 'hash table entry' },
      { kind: 'neutral', label: 'batch in a temp file' },
    ],
    inspector: {
      title: 'Work done',
      hint: 'on the stage: 6 orders, 4 customers; in the SQL: 1,000,000 and 10,000',
      columns: ['step', 'on the stage', 'at full size'],
    },
    steps: [
      {
        title: 'One query, three methods',
        body: `<p>A join pairs rows from two tables, here every order with its customer. PostgreSQL has three ways to do it: a <em>nested loop</em>, a <em>hash join</em> and a <em>merge join</em>. The planner estimates the cost of each and runs the cheapest.</p>
<p>The stage shows 6 orders and 4 customers, each order labelled with its customer. The SQL builds the real size: 1,000,000 orders and 10,000 customers, with no index on <code>customers.id</code> yet.</p>`,
        code: `CREATE TABLE customers (id int, name text);
INSERT INTO customers
SELECT g, 'customer ' || g FROM generate_series(1, 10000) g;

CREATE TABLE orders (id int PRIMARY KEY, customer_id int, total int);
INSERT INTO orders
SELECT g, 1 + g % 10000, g % 500 FROM generate_series(1, 1000000) g;

ANALYZE customers, orders;
SET max_parallel_workers_per_gather = 0;  -- keep plans short`,
        blocks: [...customers(CUSTOMERS), ...orders({ focus: [1, 2, 3, 4, 5, 6] })],
        rows: [
          io('orders', '6 rows', '1,000,000 rows', 'live', 'table'),
          io('customers', '4 rows', '10,000 rows', 'chunk', 'table'),
        ],
      },
      {
        title: 'Nested loop: scan for every row',
        body: `<p>A nested loop takes one row from the <em>outer</em> input, then reads the whole inner input looking for matches, then takes the next outer row and reads it all again. For one order that is 4 comparisons; for all six, 6 × 4 = 24.</p>
<p>At full size, all orders against all customers would be 10 billion comparisons. Limited to 10 orders it is 100,000, which is fine. A nested loop is also the only method that works for any join condition, such as <code>&lt;</code> or <code>&lt;&gt;</code>.</p>`,
        code: `SET enable_hashjoin = off;
SET enable_mergejoin = off;

EXPLAIN SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id
WHERE o.id <= 10;
-- Nested Loop
--   Join Filter: (o.customer_id = c.id)
--   -> Index Scan using orders_pkey on orders o
--   -> Seq Scan on customers c   (maybe under a Materialize node)`,
        blocks: [...customers(CUSTOMERS), ...orders({ focus: [1] })],
        links: CUSTOMERS.map((c) => link('o1', c, 'sees')),
        rows: [
          io('outer: orders', '6 rows', '10 rows (WHERE o.id <= 10)', 'live', 'outer'),
          io('inner: customers', 'read 6 times', 'read 10 times', 'chunk', 'inner'),
          io('comparisons', '6 × 4 = 24', '10 × 10,000 = 100,000', 'warning', 'work'),
        ],
      },
      {
        title: 'Nested loop with an index',
        body: `<p>Give <code>customers</code> a primary key and the inner side changes from a full scan to an index lookup: for each order, PostgreSQL descends the B-tree on <code>customers.id</code> straight to the one matching row. With 10,000 customers that is about 3 pages per lookup.</p>
<p>This is the plan you see most for small queries: few outer rows, an index on the inner side. Its cost grows with the number of outer rows, so it suits 10 orders much better than 1,000,000.</p>`,
        code: `ALTER TABLE customers ADD PRIMARY KEY (id);
RESET enable_hashjoin;
RESET enable_mergejoin;

EXPLAIN SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id
WHERE o.id <= 10;
-- Nested Loop
--   -> Index Scan using orders_pkey on orders o
--   -> Index Scan using customers_pkey on customers c
--        Index Cond: (id = o.customer_id)`,
        blocks: [...customers(), ...orders({ focus: [1, 2, 3, 4, 5, 6] })],
        links: [1, 2, 3, 4, 5, 6].map((n) => link(`o${n}`, orderOf(n))),
        rows: [
          io('outer: orders', '6 rows', '10 rows', 'live', 'outer'),
          io('inner: index lookup', '6 lookups', '10 lookups × ≈ 3 pages', 'chunk', 'inner'),
        ],
      },
      {
        title: 'Hash join: build a table first',
        body: `<p>Now join all 1,000,000 orders. A million index lookups is slow, so the planner picks a hash join. First it reads the smaller input, <code>customers</code>, once and puts every row into a <em>hash table</em> in memory. A hash function turns each key into a bucket number, so a key can later be found by looking in one bucket.</p>
<p>The hash table may use <code>work_mem</code> × <code>hash_mem_multiplier</code>: 4 MB × 2.0 = 8 MB by default since PostgreSQL 15. In 14 the multiplier was 1.0.</p>`,
        code: `EXPLAIN SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id;
-- Hash Join
--   Hash Cond: (o.customer_id = c.id)
--   -> Seq Scan on orders o
--   -> Hash
--        -> Seq Scan on customers c`,
        blocks: [...customers(CUSTOMERS), ...hashTable({ focus: CUSTOMERS }), ...orders()],
        links: CUSTOMERS.map((c) => link(c, `h${c}`)),
        rows: [
          io('build: read customers', '4 rows', '10,000 rows, once', 'chunk', 'build'),
          io('hash table', '4 buckets', 'in memory, up to 8 MB', 'key', 'memory'),
        ],
      },
      {
        title: 'Hash join: probe with each order',
        body: `<p>Then PostgreSQL reads <code>orders</code> once. For each order it hashes <code>customer_id</code>, looks in that one bucket and returns the customer it finds there. No order is compared with every customer.</p>
<p>In total each table is read once: 10,000 rows plus 1,000,000 rows, instead of 10 billion comparisons. The catch is that hashing only finds equal keys, so a hash join needs an <code>=</code> condition.</p>`,
        code: `-- same plan; the Hash node is built first,
-- then the Seq Scan on orders streams through it
-- Hash Join
--   Hash Cond: (o.customer_id = c.id)`,
        blocks: [...customers(), ...hashTable(), ...orders({ focus: [1, 2, 3, 4, 5, 6] })],
        links: [1, 2, 3, 4, 5, 6].map((n) => link(`o${n}`, `h${orderOf(n)}`)),
        rows: [
          io('probe: read orders', '6 rows, 1 bucket each', '1,000,000 rows, once', 'live', 'probe'),
          io('rows read in total', '4 + 6', '10,000 + 1,000,000', 'key', 'work'),
        ],
      },
      {
        title: 'Too big for memory: batches',
        body: `<p>If the hash table would not fit in its memory limit, PostgreSQL splits both inputs into <em>batches</em> by hash value. It keeps one batch of the hash table in memory and writes the others, with the orders that belong to them, to temporary files. Then it joins one batch at a time.</p>
<p>The result is the same, but the extra writes and reads cost time. <code>EXPLAIN ANALYZE</code> reports it on the Hash node: <code>Batches</code> above 1 means it spilled. More <code>work_mem</code> for that query can bring it back to 1.</p>`,
        code: `SET work_mem = '64kB';  -- far too small, on purpose

EXPLAIN (ANALYZE) SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id;
-- Hash  ... Buckets: …  Batches: more than 1  Memory Usage: …

RESET work_mem;`,
        ask: {
          kind: 'choose',
          prompt: 'The hash table would not fit in its memory limit. What does PostgreSQL do?',
          options: [
            'It stops the query with an out of memory error',
            'It writes some of the data to temporary files in batches',
            'It drops the hash table and starts a nested loop from the beginning',
          ],
          answer: 1,
          explain:
            'The hash join splits both inputs into batches by hash value, keeps one batch in memory and joins the others later from temporary files.',
        },
        blocks: [
          ...customers(),
          ...hashTable({ spilled: ['c2', 'c4'], focus: ['c2', 'c4'] }),
          ...orders({ focus: [1, 3, 4] }),
        ],
        rows: [
          io('batch 1', 'c1, c3 in memory', 'joined first', 'key', 'memory'),
          io('batch 2', 'c2, c4 in a temp file', 'written, read back later', 'warning', 'spilled'),
          io('orders for batch 2', 'o1, o3, o4', 'also written to a temp file', 'warning', 'spilled'),
        ],
      },
      {
        title: 'Merge join: walk two sorted lists',
        body: `<p>A merge join needs both inputs sorted on the join key. PostgreSQL then walks down both lists at once, like merging two sorted decks: if the current keys match it returns the pair, otherwise it moves forward on the side with the smaller key. Each input is read once and no hash table is built.</p>
<p>Sorted input comes from a B-tree index, here <code>customers_pkey</code>, or from a Sort node, here on <code>orders</code>. Like a hash join, it needs an <code>=</code> condition.</p>`,
        code: `SET enable_hashjoin = off;
SET enable_nestloop = off;

EXPLAIN SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id;
-- Merge Join
--   under it, in either order:
--   -> Index Scan using customers_pkey on customers c
--   -> Sort (Sort Key: o.customer_id) -> Seq Scan on orders o

RESET enable_hashjoin;
RESET enable_nestloop;`,
        ask: {
          kind: 'choose',
          prompt: 'A merge join walks two lists at the same time. What must be true of both inputs first?',
          options: [
            'Both are sorted on the join key',
            'Both fit in memory',
            'Both have a primary key on the join column',
          ],
          answer: 0,
          explain:
            'It moves forward on the side with the smaller key, which only works if both inputs arrive in key order.',
        },
        blocks: [...customers(CUSTOMERS), ...orders({ sorted: true, focus: [1, 2, 3, 4, 5, 6] })],
        links: [2, 6, 1, 4, 5, 3].map((n) => link(orderOf(n), `o${n}`)),
        rows: [
          io('sort orders', '6 rows', '1,000,000 rows', 'warning', 'sort'),
          io('customers in key order', 'from the index', '10,000 rows', 'chunk', 'index'),
          io('walk both lists', '6 + 4 steps', 'each row read once', 'live', 'merge'),
        ],
      },
      {
        title: 'The cheapest estimate wins',
        body: `<p>The planner prices all three methods from its row estimates and picks the lowest cost. A nested loop wins when the outer side is small and the inner side has an index. A hash join wins for large, unsorted inputs joined with <code>=</code>. A merge join wins when both inputs already come sorted, or the query sorts by the key anyway.</p>
<p>That makes row estimates decisive. If the planner expects 10 outer rows and 100,000 arrive, the nested loop it chose does 100,000 index lookups.</p>`,
        code: `-- see which method was chosen, and how many times
-- each inner side really ran (loops=…)
EXPLAIN (ANALYZE) SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id
WHERE o.id <= 10;`,
        blocks: [...customers(), ...hashTable(), ...orders()],
        rows: [
          io('nested loop', 'outer rows × lookup', 'few outer rows, any condition', 'live', 'loop'),
          io('hash join', 'read each input once', 'big inputs, =, fits in memory', 'key', 'hash'),
          io('merge join', 'sort, then one pass', 'sorted inputs, =', 'chunk', 'merge'),
        ],
      },
    ],
  },
  takeaways: [
    'A nested loop reads the inner input once per outer row. With an index on the inner side it is the best plan for a few outer rows, and it is the only method for conditions other than =.',
    'A hash join reads the smaller input into an in-memory hash table, then reads the other input once. It needs =, and spills to temp files in batches when the hash table exceeds work_mem × hash_mem_multiplier.',
    'A merge join walks two inputs sorted on the key, from an index or a Sort node. It also needs =.',
    'The planner picks by estimated cost, so a wrong row estimate can pick the wrong method.',
  ],
  further: [
    {
      label: 'Planner/optimizer: join strategies',
      href: 'https://www.postgresql.org/docs/current/planner-optimizer.html',
    },
    { label: 'Using EXPLAIN', href: 'https://www.postgresql.org/docs/current/using-explain.html' },
    {
      label: 'work_mem and hash_mem_multiplier',
      href: 'https://www.postgresql.org/docs/current/runtime-config-resource.html#GUC-WORK-MEM',
    },
    {
      label: 'Planner method configuration (enable_hashjoin and others)',
      href: 'https://www.postgresql.org/docs/current/runtime-config-query.html#RUNTIME-CONFIG-QUERY-ENABLE',
    },
  ],
};
