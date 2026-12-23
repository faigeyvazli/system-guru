import type { Situation } from '../types';

export const slowParentDelete: Situation = {
  slug: 'slow-parent-delete',
  title: 'Deleting one customer takes a minute',
  topic: 'Constraints',
  level: 'Mid',
  minutes: 5,
  summary: 'A delete by primary key is slow, although the row is found at once.',
  prompt: `<p>Support deletes test customers by hand. Deleting one row by its primary key takes about a minute, and the customer has no orders at all.</p><p>The primary key index is fine: a <code>SELECT</code> with the same <code>WHERE</code> takes under a millisecond. Where does the minute go?</p>`,
  evidence: [
    {
      label: 'EXPLAIN ANALYZE, shortened',
      text: `BEGIN;
EXPLAIN ANALYZE DELETE FROM customers WHERE id = 91;

Delete on customers  (actual time=0.09..0.09 rows=0 loops=1)
  ->  Index Scan using customers_pkey on customers
        (actual time=0.03..0.03 rows=1 loops=1)
        Index Cond: (id = 91)
Trigger for constraint orders_customer_id_fkey: time=58210.331 calls=1
Execution Time: 58210.550 ms
ROLLBACK;`,
    },
  ],
  hint: 'The plan nodes add up to less than a millisecond. Look below them.',
  covers: [
    'The time is in the foreign key check, not in the delete',
    'PostgreSQL must prove that no order points at customer 91, so it searches <code>orders</code>',
    'It does not create an index on the referencing column for you',
    'Without that index the check reads the whole <code>orders</code> table',
    'Fix: <code>CREATE INDEX CONCURRENTLY</code> on <code>orders (customer_id)</code>',
  ],
  answer: `<p>Finding and deleting the row took 0.09 ms. The minute is on the trigger line: <code>orders_customer_id_fkey</code>. A foreign key is enforced by internal triggers. When you delete a customer, PostgreSQL runs a small query on <code>orders</code> to check that nothing refers to it. That the customer has no orders does not help: the search has to look everywhere to know that.</p><p>PostgreSQL requires a unique index on the <em>referenced</em> column, <code>customers.id</code>. It does not create one on the <em>referencing</em> column, <code>orders.customer_id</code>. So the check reads all of <code>orders</code>, once for each deleted customer.</p><p>I would create that index with <code>CONCURRENTLY</code>, so orders can still be written meanwhile. It also speeds up joins and the common "orders of this customer" query. Then I would look for other foreign keys without an index. Not every one needs it: if parent rows are never deleted and their keys never change, the check never runs.</p>`,
  proof: {
    intro: 'Add the missing index, then list single-column foreign keys that no index starts with.',
    code: `CREATE INDEX CONCURRENTLY orders_customer_id_idx ON orders (customer_id);

SELECT c.conrelid::regclass AS referencing_table, a.attname AS column_name
FROM pg_constraint c
JOIN pg_attribute a
  ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
WHERE c.contype = 'f'
  AND cardinality(c.conkey) = 1
  AND NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
      AND i.indpred IS NULL AND i.indisvalid
  );`,
  },
  weak: {
    says: '"I would drop the foreign key; the application checks it anyway."',
    why: 'It trades a missing index for wrong data. An application check has the same race as any read followed by a write: an order can be inserted between the check and the delete.',
  },
  followUps: [
    {
      q: 'Would ON DELETE CASCADE make it faster?',
      a: 'No. It has to find the orders in order to delete them, one query for each parent row, so it needs the same index.',
    },
    {
      q: 'Does inserting an order have the same problem?',
      a: 'No. That check looks up <code>customers.id</code>, which always has a unique index. It also locks the customer row <code>FOR KEY SHARE</code>, which blocks a delete but not an ordinary update.',
    },
  ],
  lessons: ['foreign-keys', 'explain-analyze', 'triggers'],
  sources: [
    { label: 'Foreign keys', href: 'https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-FK' },
    { label: 'Using EXPLAIN', href: 'https://www.postgresql.org/docs/current/using-explain.html' },
  ],
};
