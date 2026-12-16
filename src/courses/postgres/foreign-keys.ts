import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: customers (back floor) and orders (front floor, labelled with their customer). The foreign key's
 * internal triggers do the work: checking a new order locks its customer FOR KEY SHARE (dashed outline);
 * deleting a customer looks for orders that point at it, which without an index means reading every order.
 */

const CUST_Y = 0;
const ORD_Y = 3;
const ORD_X = 1;
const CUSTOMERS = ['c1', 'c2', 'c3'];
const ORDERS = ['c1', 'c2', 'c1', 'c2', 'c1'];

const customers = (opts: { locked?: string[]; gone?: string[]; focus?: string[] } = {}): Block[] =>
  CUSTOMERS.filter((c) => !opts.gone?.includes(c)).map((c) =>
    tup(c, CUSTOMERS.indexOf(c) + 1, opts.locked?.includes(c) ? 'expiring' : 'chunk', c, {
      y0: CUST_Y,
      focus: opts.focus?.includes(c),
    }),
  );
const orders = (opts: { extra?: string; focus?: number[] } = {}): Block[] => {
  const list = opts.extra ? [...ORDERS, opts.extra] : ORDERS;
  return list.map((c, i) =>
    tup(`o${i + 1}`, i + 1, i >= ORDERS.length ? 'new' : 'live', c, {
      x0: ORD_X,
      y0: ORD_Y,
      focus: opts.focus?.includes(i + 1),
    }),
  );
};
const link = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});
const scanAll = (c: string, n = ORDERS.length): Link[] =>
  Array.from({ length: n }, (_, i) => link(c, `o${i + 1}`, 'sees'));

const fact = (what: string, detail: string, state: InspectorRow['state'], label: string) =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'foreign-keys',
  module: 'objects',
  title: 'Foreign keys are triggers in disguise',
  summary:
    'A REFERENCES clause looks like a static rule, but every insert into the child and every delete from the parent runs a hidden query. Watch the check lock the parent row, see why deleting a customer can read every order, and how to add a foreign key to a big table without blocking writes. This is referential integrity.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Row locks live inside the row', 'What a trigger does to every row'],
  scene: {
    floors: [
      { x: 0, y: CUST_Y, cols: 3, rows: 1, numbers: false, label: 'referenced: customers' },
      { x: ORD_X, y: ORD_Y, cols: 6, rows: 1, numbers: false, label: 'referencing: orders · label = customer' },
    ],
    legend: [
      { kind: 'chunk', label: 'customer' },
      { kind: 'expiring', label: 'customer locked FOR KEY SHARE' },
      { kind: 'live', label: 'order' },
      { kind: 'new', label: 'order being inserted' },
    ],
    inspector: {
      title: 'What the foreign key does',
      hint: 'queries run by the internal RI triggers',
      columns: ['action', 'what runs'],
    },
    steps: [
      {
        title: 'A rule run by hidden triggers',
        body: `<p><code>customer_id int REFERENCES customers (id)</code> promises that every order points at an existing customer. PostgreSQL keeps that promise with <em>internal triggers</em>, created along with the constraint: AFTER row triggers on <code>orders</code> for inserts and updates, and on <code>customers</code> for deletes and updates.</p>
<p>They do not show up in <code>\\d orders</code>, but they are in <code>pg_trigger</code>, marked as internal.</p>`,
        code: `CREATE TABLE orders (
  id bigint PRIMARY KEY,
  customer_id int NOT NULL REFERENCES customers (id),
  total int
);

SELECT tgname, tgrelid::regclass FROM pg_trigger WHERE tgisinternal
  AND tgconstraint = (SELECT oid FROM pg_constraint WHERE conname = 'orders_customer_id_fkey');`,
        blocks: [...customers(), ...orders()],
        rows: [
          fact('on orders', 'AFTER INSERT, AFTER UPDATE: check the customer', 'neutral', 'trigger'),
          fact('on customers', 'AFTER DELETE, AFTER UPDATE: check the orders', 'neutral', 'trigger'),
        ],
      },
      {
        title: 'Inserting an order checks the customer',
        ask: {
          kind: 'choose',
          prompt: 'A new order is inserted for customer c2. What does the foreign key check do to the c2 row?',
          options: [
            'Nothing: it only reads the row, with no lock',
            'It locks the row <code>FOR KEY SHARE</code> until the transaction ends',
            'It locks the row <code>FOR UPDATE</code> until the transaction ends',
          ],
          answer: 1,
          explain:
            'The internal trigger locks the referenced row <code>FOR KEY SHARE</code>, so nobody can delete or re-key it before this transaction ends.',
        },
        body: `<p>A new order for c2 is inserted. At the end of the statement, the internal trigger on <code>orders</code> runs a query against <code>customers</code>: find the row with this id and lock it <code>FOR KEY SHARE</code>.</p>
<p>The lock is the point. It stops another transaction from deleting c2, or changing its id, until this transaction ends. Without it, a concurrent delete could leave the new order pointing at nothing.</p>`,
        code: `INSERT INTO orders VALUES (6, 2, 40);

-- what the RI trigger runs (from ri_triggers.c):
-- SELECT 1 FROM ONLY customers x WHERE id = $1 FOR KEY SHARE OF x`,
        blocks: [...customers({ locked: ['c2'], focus: ['c2'] }), ...orders({ extra: 'c2', focus: [6] })],
        links: [link('o6', 'c2')],
        rows: [
          fact('INSERT order 6', 'customer 2 found', 'live', 'ok'),
          fact('customer 2', 'locked FOR KEY SHARE until COMMIT', 'expiring', 'locked'),
        ],
      },
      {
        title: 'No customer, no order',
        body: `<p>If the check finds no row, the trigger raises an error and the whole statement fails. The message names the constraint and the missing key, which makes it easy to trace.</p>
<p>Because the check runs at the end of the statement, a single statement may insert a customer and its orders together. With a <code>DEFERRABLE</code> constraint, the check can even wait until <code>COMMIT</code>.</p>`,
        code: `INSERT INTO orders VALUES (7, 9, 15);
-- ERROR: insert or update on table "orders" violates foreign key
--        constraint "orders_customer_id_fkey"
-- DETAIL: Key (customer_id)=(9) is not present in table "customers".`,
        blocks: [...customers({ locked: ['c2'] }), ...orders({ extra: 'c2' })],
        rows: [
          fact('INSERT order 7', 'customer 9 not found', 'warning', 'error'),
          fact('statement', 'rolled back', 'dead', 'failed'),
        ],
      },
      {
        title: 'Key share lets most updates through',
        ask: {
          kind: 'choose',
          prompt:
            "Order 6's transaction is still open. Another session runs <code>UPDATE customers SET email = 'new@example.com' WHERE id = 2</code>. What happens?",
          options: ['It waits until order 6 commits', 'It runs at once', 'It fails with an error'],
          answer: 1,
          explain:
            'Changing the email takes <code>FOR NO KEY UPDATE</code>, which does not conflict with <code>FOR KEY SHARE</code>.',
        },
        body: `<p><code>FOR KEY SHARE</code> is the weakest row lock. An <code>UPDATE</code> of c2's name or email takes <code>FOR NO KEY UPDATE</code>, which does not conflict with it, so it runs without waiting while orders are being inserted.</p>
<p>Only a <code>DELETE</code> of c2, or an update of its key column, takes <code>FOR UPDATE</code> and has to wait. Before PostgreSQL 9.3 the check used a stronger lock, and busy parent rows were a classic source of waits and deadlocks.</p>`,
        code: `-- another session, while order 6's transaction is open:
UPDATE customers SET email = 'new@example.com' WHERE id = 2;  -- no wait
DELETE FROM customers WHERE id = 2;                            -- waits`,
        blocks: [...customers({ locked: ['c2'], focus: ['c2'] }), ...orders({ extra: 'c2' })],
        rows: [
          fact('UPDATE customers SET email', 'FOR NO KEY UPDATE: compatible', 'live', 'no wait'),
          fact('DELETE customer 2', 'FOR UPDATE: conflicts', 'warning', 'waits'),
        ],
      },
      {
        title: 'Deleting a customer reads the orders',
        body: `<p>Now delete c3. The internal trigger on <code>customers</code> must make sure no order still points at it, so it queries <code>orders</code> for <code>customer_id = 3</code>.</p>
<p>PostgreSQL does not create an index on the referencing column for you. Without one, that query is a sequential scan of all of <code>orders</code>, once for every deleted customer. Deleting 1,000 customers from a 50-million-row orders table means 1,000 full scans.</p>`,
        code: `DELETE FROM customers WHERE id = 3;
-- RI trigger: SELECT 1 FROM ONLY orders x WHERE customer_id = $1 FOR KEY SHARE OF x
-- no index on orders.customer_id → Seq Scan on orders, per customer`,
        blocks: [...customers({ focus: ['c3'] }), ...orders({ extra: 'c2' })],
        links: scanAll('c3', ORDERS.length + 1),
        rows: [
          fact('DELETE customer 3', 'look for orders with customer_id = 3', 'neutral', 'check'),
          fact('no index', 'every order read', 'warning', 'scan'),
        ],
      },
      {
        title: 'Index the referencing column',
        body: `<p>An index on <code>orders (customer_id)</code> turns each check into an index lookup that touches a few pages. It also speeds up the joins between the two tables, which is usually why the foreign key exists.</p>
<p>It is the most common missing index in PostgreSQL schemas. Make it a habit to create one with every foreign key, unless the parent rows are never deleted or re-keyed.</p>`,
        code: `CREATE INDEX orders_customer_id_idx ON orders (customer_id);

DELETE FROM customers WHERE id = 3;
-- check: Index Scan using orders_customer_id_idx, no rows → delete ok`,
        blocks: [...customers({ gone: ['c3'] }), ...orders({ extra: 'c2' })],
        rows: [
          fact('check per deleted customer', 'index lookup: a few pages', 'live', 'fast'),
          fact('customer 3', 'deleted: no orders referenced it', 'dead', 'gone'),
        ],
      },
      {
        title: 'What happens to the orders',
        body: `<p>The <code>ON DELETE</code> action decides. <code>NO ACTION</code>, the default, raises an error if orders remain, and its check can be deferred to the end of the transaction. <code>RESTRICT</code> raises it at once and cannot be deferred. <code>CASCADE</code> deletes the orders; <code>SET NULL</code> clears their <code>customer_id</code>.</p>
<p>Cascades run through the same triggers, one query per parent row. Deleting one customer with 100,000 orders deletes 100,000 rows inside that one statement.</p>`,
        code: `ALTER TABLE orders DROP CONSTRAINT orders_customer_id_fkey,
  ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id)
  REFERENCES customers (id) ON DELETE CASCADE;

DELETE FROM customers WHERE id = 1;  -- also deletes orders 1, 3 and 5`,
        blocks: [...customers({ gone: ['c3'], focus: ['c1'] }), ...orders({ extra: 'c2', focus: [1, 3, 5] })],
        links: [link('c1', 'o1'), link('c1', 'o3'), link('c1', 'o5')],
        rows: [
          fact('NO ACTION (default)', 'error if referenced; deferrable', 'neutral', 'action'),
          fact('RESTRICT', 'error at once; not deferrable', 'neutral', 'action'),
          fact('CASCADE', 'delete the orders too', 'warning', 'action'),
        ],
      },
      {
        title: 'Adding a foreign key to a big table',
        body: `<p><code>ALTER TABLE … ADD FOREIGN KEY</code> checks every existing order, and while it does it holds a SHARE ROW EXCLUSIVE lock on both tables, which blocks inserts, updates and deletes. On a big table that can take minutes.</p>
<p>Split it in two. <code>NOT VALID</code> adds the constraint at once and checks only new rows. <code>VALIDATE CONSTRAINT</code> later checks the old rows under a SHARE UPDATE EXCLUSIVE lock, which lets normal writes continue.</p>`,
        code: `ALTER TABLE orders ADD CONSTRAINT orders_customer_id_fkey
  FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID;  -- instant

ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_id_fkey;
-- reads all orders, writes keep running`,
        blocks: [...customers({ gone: ['c3'] }), ...orders({ extra: 'c2', focus: [1, 2, 3, 4, 5, 6] })],
        rows: [
          fact('ADD FOREIGN KEY', 'SHARE ROW EXCLUSIVE on both tables: writes wait', 'warning', 'blocks'),
          fact('NOT VALID, then VALIDATE', 'SHARE UPDATE EXCLUSIVE: writes continue', 'live', 'safe'),
        ],
      },
    ],
  },
  takeaways: [
    'Foreign keys are enforced by internal AFTER triggers on both tables, which run small queries at the end of each statement.',
    'Inserting or updating a referencing row locks the referenced row FOR KEY SHARE, which blocks deletes and key changes but not ordinary updates.',
    'Deleting or re-keying a referenced row queries the referencing table; PostgreSQL does not index the referencing column for you, so add that index.',
    'Cascading actions run one query per parent row. Add foreign keys to large tables with NOT VALID, then VALIDATE CONSTRAINT.',
  ],
  further: [
    { label: 'Foreign keys', href: 'https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-FK' },
    {
      label: 'ALTER TABLE: NOT VALID and VALIDATE CONSTRAINT',
      href: 'https://www.postgresql.org/docs/current/sql-altertable.html',
    },
    {
      label: 'ri_triggers.c (source tree)',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/utils/adt/ri_triggers.c',
    },
  ],
};
