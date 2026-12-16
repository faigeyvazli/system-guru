import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the leaf level of one B-tree index, entries in index order from the left. For the two-column
 * index on (customer_id, created_at) an entry is labelled customer letter + day ("B2" = customer B, day 2).
 * Entries a query reads are focused, entries it can skip are grey. Later steps show other indexes on the
 * same orders table (partial, expression, INCLUDE); their entries replace the first index's.
 */

const N = 8;
const PAIRS = ['A1', 'A2', 'A3', 'B1', 'B2', 'C1', 'C2', 'C3'];

const leaf = (read: string[] = [], skip: string[] = []): Block[] =>
  PAIRS.map((p, i) => tup(`e${p}`, i + 1, skip.includes(p) ? 'neutral' : 'key', p, { focus: read.includes(p) }));
const other = (prefix: string, labels: string[], focus: number[] = []): Block[] =>
  labels.map((l, i) => tup(`${prefix}${i}`, i + 1, 'key', l, { focus: focus.includes(i + 1) }));

const q = (where: string, reads: string, state: InspectorRow['state'], label: string) =>
  row([where, reads], state, label);

export const lesson: Lesson = {
  slug: 'index-design',
  module: 'indexes',
  title: 'One index, many queries',
  summary:
    'An index on two columns is sorted by the first, then the second, and that order decides which queries it can serve. Watch which WHERE clauses read one tidy stretch of entries and which cannot, then shrink indexes with a WHERE, index an expression and carry extra columns with INCLUDE. This is multicolumn, partial, expression and covering index design.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19 (skip scan since 18)',
  prerequisites: ['How an index finds a row in 3 hops', 'Answering from the index alone'],
  scene: {
    cols: N,
    rows: 1,
    floorLabel: 'B-tree leaf entries, in index order',
    legend: [
      { kind: 'key', label: 'index entry' },
      { kind: 'neutral', label: 'not read by this query' },
    ],
    inspector: {
      title: 'Which entries the query reads',
      hint: 'orders: 3 customers (A, B, C), days 1 to 3',
      columns: ['WHERE', 'entries read'],
    },
    steps: [
      {
        title: 'Sorted by the first column, then the second',
        body: `<p>An index on <code>(customer_id, created_at)</code> sorts its entries by <code>customer_id</code>, and only among entries with the same customer by <code>created_at</code>. Like a phone book sorted by surname, then first name.</p>
<p>On the stage each entry is a customer letter and a day: all of A's orders by day, then B's, then C's. Every question this index can answer well comes down to finding one contiguous stretch of that list.</p>`,
        code: `CREATE INDEX orders_cust_day ON orders (customer_id, created_at);`,
        blocks: leaf(PAIRS),
        rows: [q('index order', 'A1 A2 A3 B1 B2 C1 C2 C3', 'key', 'order')],
      },
      {
        title: 'Equality on the first column: one stretch',
        body: `<p><code>WHERE customer_id = 'B'</code> is easy: B's entries sit together. PostgreSQL descends the tree once to the first B and reads to the right until the customer changes. Two entries read, the rest never touched.</p>
<p>This is the leading-column rule from the docs: a multicolumn B-tree index is most efficient when there are conditions on its leading, leftmost, columns. B is the only customer the query asked about, so only B's entries are read.</p>`,
        code: `EXPLAIN SELECT * FROM orders WHERE customer_id = 'B';
-- Index Scan using orders_cust_day on orders
--   Index Cond: (customer_id = 'B')`,
        blocks: leaf(['B1', 'B2'], ['A1', 'A2', 'A3', 'C1', 'C2', 'C3']),
        rows: [q("customer_id = 'B'", 'B1, B2: one descent, one stretch', 'live', 'good')],
      },
      {
        title: 'Then a range on the second',
        body: `<p>Add <code>AND created_at &gt;= day 2</code>. Within B's entries the days are sorted, so the descent can go straight to B2 and stop when B ends: an even shorter stretch.</p>
<p>The pattern to aim for: equality conditions on the first columns, a range or <code>ORDER BY</code> on the last one. Put the column you compare with <code>=</code> before the one you compare with <code>&gt;</code>, <code>&lt;</code> or sort by.</p>`,
        code: `EXPLAIN SELECT * FROM orders
WHERE customer_id = 'B' AND created_at >= '2026-12-02'
ORDER BY created_at;   -- already in index order: no Sort node`,
        ask: {
          kind: 'pick',
          prompt:
            'The query now also asks for <code>created_at</code> of day 2 or later, for customer B. The descent goes straight to the first entry that can match. Which block is it?',
          answer: 'eB2',
          explain:
            'Within B the days are sorted, so the first B entry from day 2 on is B2, and the scan stops when B ends.',
        },
        blocks: leaf(['B2'], ['A1', 'A2', 'A3', 'B1', 'C1', 'C2', 'C3']),
        rows: [
          q("customer_id = 'B' AND created_at >= day 2", 'B2 only', 'live', 'good'),
          q('ORDER BY created_at', 'free: entries already sorted', 'live', 'good'),
        ],
      },
      {
        title: 'Only the second column: scattered',
        body: `<p><code>WHERE created_at = day 2</code> alone is a different story. The day-2 entries are A2, B2 and C2, spread across the index. There is no single stretch to read.</p>
<p>Before PostgreSQL 18 the planner usually ignores this index for that query, or reads all of it. PostgreSQL 18 adds <em>skip scan</em>: one short descent per distinct customer, which pays off when the leading column has few distinct values, like three here, and not when it has millions.</p>`,
        code: `EXPLAIN SELECT * FROM orders WHERE created_at = '2026-12-02';
-- 14 to 17: Seq Scan, or a full index scan
-- 18+: may use orders_cust_day with a skip scan
--      ("Index Searches" above 1 in EXPLAIN ANALYZE)`,
        blocks: leaf(['A2', 'B2', 'C2'], ['A1', 'A3', 'B1', 'C1', 'C3']),
        rows: [
          q('created_at = day 2', 'A2, B2, C2: three separate places', 'warning', 'scattered'),
          q('PostgreSQL 18 skip scan', 'one descent per customer', 'neutral', '18+'),
        ],
      },
      {
        title: 'Column order is a design choice',
        body: `<p>Reversed, as <code>(created_at, customer_id)</code>, the index sorts all orders by day first. "Customer B since day 2" would then have to read every customer's entries from day 2 on and filter out the others.</p>
<p>So choose the order from the queries you run most: columns compared with <code>=</code> first, most selective among them first when it makes no other difference, the range or sort column last. One well-ordered index often serves several queries.</p>`,
        code: `-- the same columns, the other order: worse for the queries above
CREATE INDEX orders_day_cust ON orders (created_at, customer_id);`,
        blocks: other('d', ['1A', '1B', '1C', '2A', '2B', '2C', '3A', '3B'], [5, 6, 7, 8]),
        rows: [
          q('(created_at, customer_id): B since day 2', '2A 2B 2C 3A 3B…: B filtered out of all', 'warning', 'worse'),
        ],
      },
      {
        title: 'A partial index: only the rows you ask for',
        body: `<p>If queries only ever look for pending orders, index only those. A <em>partial index</em> has a <code>WHERE</code> clause, and contains entries only for rows that satisfy it. With 2% of orders pending, it is about fifty times smaller than a full index, and cheaper to keep up to date.</p>
<p>The planner uses it when the query's <code>WHERE</code> implies the index's. A partial unique index enforces uniqueness only among those rows, for example one open cart per customer.</p>`,
        code: `CREATE INDEX orders_pending ON orders (created_at)
  WHERE status = 'pending';

SELECT * FROM orders WHERE status = 'pending' AND created_at < now() - interval '1 hour';

CREATE UNIQUE INDEX one_open_cart ON carts (customer_id) WHERE open;`,
        ask: {
          kind: 'choose',
          prompt:
            "An index on <code>(created_at)</code> has the clause <code>WHERE status = 'pending'</code>. Which query can use it?",
          options: [
            "<code>WHERE status = 'pending' AND created_at &lt; now() - interval '1 hour'</code>",
            "<code>WHERE created_at &lt; now() - interval '1 hour'</code>",
            "<code>WHERE status = 'shipped' AND created_at &lt; now() - interval '1 hour'</code>",
          ],
          answer: 0,
          explain:
            "The planner uses a partial index only when the query's WHERE implies the index's, and the index holds entries for pending orders alone.",
        },
        blocks: other('p', ['B1', 'C2', 'C3'], [1, 2, 3]),
        rows: [
          q('orders_pending', 'entries only for pending orders', 'live', 'small'),
          q("query must say status = 'pending'", 'or the index cannot be used', 'neutral', 'rule'),
        ],
      },
      {
        title: 'An expression index',
        body: `<p>An index can store the result of an expression instead of a column. Logins compare emails without case: <code>WHERE lower(email) = lower($1)</code>. An index on <code>email</code> cannot help, because it is sorted by the original text; an index on <code>lower(email)</code> stores exactly the value being compared.</p>
<p>The expression must match the query's and use only immutable functions. Run <code>ANALYZE</code> after creating it, so the planner collects statistics on the expression.</p>`,
        code: `CREATE INDEX users_email_lower ON users (lower(email));
ANALYZE users;

SELECT * FROM users WHERE lower(email) = 'ann@example.com';  -- uses it
SELECT * FROM users WHERE email = 'Ann@Example.com';         -- does not`,
        blocks: other('x', ['ann', 'bob', 'cy', 'dee'], [1]),
        rows: [
          q("lower(email) = 'ann@…'", 'one entry', 'live', 'match'),
          q("email = 'Ann@…'", 'different expression: index unused', 'warning', 'no'),
        ],
      },
      {
        title: 'INCLUDE: carry columns along',
        body: `<p>An index-only scan needs every column the query reads to be in the index. <code>INCLUDE</code>, since PostgreSQL 11, adds columns to the leaf entries without making them part of the sort order. An index on <code>customer_id INCLUDE (total)</code> answers "sum of B's totals" without touching the table, when the visibility map allows.</p>
<p>Included columns cannot be searched or sorted by, and every one makes the index bigger.</p>`,
        code: `CREATE INDEX orders_cust_total ON orders (customer_id) INCLUDE (total);

EXPLAIN SELECT sum(total) FROM orders WHERE customer_id = 'B';
-- Index Only Scan using orders_cust_total on orders`,
        blocks: other('i', ['A:20', 'A:35', 'A:10', 'B:40', 'B:15', 'C:5', 'C:60', 'C:25'], [4, 5]),
        rows: [q("customer_id = 'B'", 'B:40, B:15: totals in the entries', 'live', 'covering')],
      },
      {
        title: 'Every index costs every write',
        body: `<p>Each <code>INSERT</code> adds an entry to every index on the table, and an <code>UPDATE</code> that changes an indexed column cannot be a HOT update, so it touches every index too. Ten indexes make writes far slower than two.</p>
<p>Prefer a few indexes shaped for your main queries over one per column. <code>pg_stat_user_indexes</code> shows how often each one is used; an index with zero scans since the statistics were reset is a candidate to drop.</p>`,
        code: `SELECT indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid))
FROM pg_stat_user_indexes
WHERE relname = 'orders'
ORDER BY idx_scan;   -- 0 scans: probably unused`,
        blocks: leaf(),
        rows: [
          q('each extra index', 'one more entry per INSERT', 'warning', 'cost'),
          q('indexed column changed', 'no HOT update: every index touched', 'warning', 'cost'),
          q('idx_scan = 0', 'candidate to drop', 'neutral', 'check'),
        ],
      },
    ],
  },
  takeaways: [
    'A multicolumn B-tree is sorted by its first column, then the next; it serves queries that pin the leading columns and range over, or sort by, the last.',
    'Without a condition on the leading column the entries are scattered; PostgreSQL 18 skip scan helps only when that column has few distinct values.',
    'Partial indexes cover only rows matching their WHERE; expression indexes store a computed value the query must repeat exactly.',
    'INCLUDE adds non-key columns for index-only scans. Every index slows every write, so keep the ones your queries use.',
  ],
  further: [
    { label: 'Multicolumn indexes', href: 'https://www.postgresql.org/docs/current/indexes-multicolumn.html' },
    { label: 'Partial indexes', href: 'https://www.postgresql.org/docs/current/indexes-partial.html' },
    { label: 'Indexes on expressions', href: 'https://www.postgresql.org/docs/current/indexes-expressional.html' },
    { label: 'CREATE INDEX: INCLUDE', href: 'https://www.postgresql.org/docs/current/sql-createindex.html' },
  ],
};
