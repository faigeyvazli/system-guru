import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one tile per sequence value, 1 to 10, with the sequence standing behind as a pillar whose label
 * shows its last value. A value that ended up as a row id is teal; one that was handed out but never
 * stored, a gap, is dead; one reserved in a session's cache but not yet used is amber.
 */

const N = 10;
type V = 'used' | 'gap' | 'cached';
const values = (states: Partial<Record<number, V>>, focus: number[] = []): Block[] =>
  Object.entries(states).map(([k, v]) => {
    const n = Number(k);
    return tup(`v${n}`, n, v === 'used' ? 'live' : v === 'gap' ? 'dead' : 'new', String(n), {
      focus: focus.includes(n),
    });
  });
const seq = (last: string, focus = false): Block =>
  pillar('seq', 4.2, -1.8, `orders_id_seq · last ${last}`, { kind: 'header', h: 1.3, focus });

const r = (what: string, detail: string, state: InspectorRow['state'], label: string) =>
  row([what, detail], state, label);
const used = (...ns: number[]) => Object.fromEntries(ns.map((n) => [n, 'used'])) as Record<number, V>;

export const lesson: Lesson = {
  slug: 'sequences',
  module: 'objects',
  title: 'Why your ids have gaps',
  summary:
    'Auto-increment ids skip numbers, arrive out of order and sometimes jump by dozens, and none of it is a bug. Watch a sequence hand out values outside any transaction, lose them to rollbacks, caches and crashes, and see what it takes to get numbers with no gaps. These are sequences and identity columns.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Write the diary first', 'Row locks live inside the row'],
  scene: {
    cols: N,
    rows: 1,
    floorLabel: 'values of orders_id_seq',
    legend: [
      { kind: 'live', label: 'value stored as an id' },
      { kind: 'dead', label: 'gap: handed out, never stored' },
      { kind: 'new', label: 'reserved in a session cache' },
      { kind: 'header', label: 'the sequence' },
    ],
    inspector: {
      title: 'Values handed out',
      hint: 'from <code>nextval()</code>; example sessions',
      columns: ['value', 'what happened'],
    },
    steps: [
      {
        title: 'A counter beside the table',
        body: `<p>An identity column gets its values from a <em>sequence</em>: a tiny one-row object whose only job is to hand out the next number. Each insert calls <code>nextval()</code> on it. The first three orders get ids 1, 2 and 3.</p>
<p>The sequence is a separate object from the table. You can see it, call it yourself, and set it to any value with <code>setval()</code>.</p>`,
        code: `CREATE TABLE orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  total int
);
INSERT INTO orders (total) VALUES (10), (20), (30);

SELECT pg_get_serial_sequence('orders', 'id');  -- public.orders_id_seq`,
        blocks: [seq('3', true), ...values(used(1, 2, 3), [1, 2, 3])],
        rows: [r('1, 2, 3', 'orders 1 to 3', 'live', 'stored')],
      },
      {
        title: 'nextval is never rolled back',
        ask: {
          kind: 'choose',
          prompt:
            'Session A takes id 4 and session B takes id 5. A rolls back and B commits. What id does the next insert get?',
          options: ['4, because A gave it back', '6', '5, because the sequence went back to the last committed id'],
          answer: 1,
          explain:
            'A value from <code>nextval()</code> is not reclaimed when its transaction aborts, so 4 stays a gap.',
        },
        body: `<p>Sessions A and B insert at the same time: A gets 4, B gets 5. Then A rolls back. Its row disappears, but the sequence does not take 4 back. The next order gets 6, and 4 is a gap forever.</p>
<p>This is deliberate. If a rollback could return a value, B would have to wait to see whether A commits before taking a number. Sequences never wait for anyone, so they stay fast under any load.</p>`,
        code: `-- A
BEGIN; INSERT INTO orders (total) VALUES (40);  -- id 4
-- B
INSERT INTO orders (total) VALUES (50);         -- id 5
-- A
ROLLBACK;                                      -- 4 is gone for good`,
        blocks: [seq('5', true), ...values({ ...used(1, 2, 3, 5), 4: 'gap' }, [4, 5])],
        rows: [r('4', 'A rolled back: never stored', 'dead', 'gap'), r('5', 'B committed', 'live', 'stored')],
      },
      {
        title: 'Failed and upserted inserts use values too',
        body: `<p>The id is computed before the row is checked. An insert that then fails on a constraint has already taken its number. So has an <code>INSERT … ON CONFLICT</code> that ends up updating an existing row instead: the proposed row was built, id included, before the conflict was found.</p>
<p>A busy upsert workload can burn far more sequence values than it stores rows. With <code>bigint</code> that does not matter; with <code>int</code>, check how close you are to 2,147,483,647.</p>`,
        code: `-- with CHECK (total > 0) on orders:
INSERT INTO orders (total) VALUES (-1);   -- fails: id 6 used up

SELECT last_value FROM orders_id_seq;     -- 6, though no row has id 6`,
        blocks: [seq('6', true), ...values({ ...used(1, 2, 3, 5), 4: 'gap', 6: 'gap' }, [6])],
        rows: [
          r('6', 'insert failed after nextval', 'dead', 'gap'),
          r('ON CONFLICT … DO UPDATE', 'takes a value even when it updates', 'warning', 'gap'),
        ],
      },
      {
        title: 'Caches reserve blocks of values',
        body: `<p>With <code>CACHE 3</code>, each session reserves three values at a time in its own memory, so most inserts skip the shared sequence entirely. Session C takes 7 to 9 and uses 7; session D takes 10 to 12 and uses 10.</p>
<p>Ids are now out of order across sessions: D's row, 10, may be committed before C's next one, 8. When C disconnects, 8 and 9 are lost. The default is <code>CACHE 1</code>, no reservation.</p>`,
        code: `ALTER SEQUENCE orders_id_seq CACHE 3;

-- session C: nextval → 7   (8, 9 reserved in C's memory)
-- session D: nextval → 10  (11, 12 reserved in D's memory)`,
        blocks: [
          seq('12', true),
          ...values({ ...used(1, 2, 3, 5, 7, 10), 4: 'gap', 6: 'gap', 8: 'cached', 9: 'cached' }, [7, 8, 9, 10]),
        ],
        rows: [
          r('7', 'session C', 'live', 'stored'),
          r('8, 9', "reserved in C's cache; lost if C disconnects", 'new', 'cached'),
          r('10', 'session D (11, 12 cached)', 'live', 'stored'),
        ],
      },
      {
        title: 'A crash can skip 32 values',
        ask: {
          kind: 'choose',
          prompt:
            'The server crashes after ids up to 10 were used. What can <code>nextval()</code> return after recovery?',
          options: [
            'Always 11, the next unused number',
            'A number above 11, because some values are skipped',
            '1, because the sequence starts again',
          ],
          answer: 1,
          explain:
            'A sequence logs its value 32 steps ahead, so after a crash it continues from the logged value and skips up to 32 numbers.',
        },
        body: `<p>Writing a WAL record for every <code>nextval()</code> would be costly, so a sequence logs its value 32 steps ahead and then hands out the next 32 without logging. After a crash, recovery restores the logged value, so the sequence continues from there: up to 32 numbers are skipped.</p>
<p>The same happens after failing over to a streaming replica, which replays those same WAL records. Values are never repeated, only skipped.</p>`,
        code: `-- server crashes after ids up to 10 were used
-- after recovery:
SELECT nextval('orders_id_seq');  -- e.g. 34, not 11

-- source: SEQ_LOG_VALS = 32 in src/backend/commands/sequence.c`,
        blocks: [seq('33', true), ...values({ ...used(1, 2, 3, 5, 7, 10), 4: 'gap', 6: 'gap', 8: 'gap', 9: 'gap' })],
        rows: [
          r('8, 9', 'C disconnected: cache lost', 'dead', 'gap'),
          r('11 … 33', 'skipped after the crash', 'dead', 'gap'),
          r('34', 'next value', 'live', 'next'),
        ],
      },
      {
        title: 'Identity columns and serial',
        body: `<p><code>serial</code> is shorthand from older versions: an <code>int</code> column with a sequence and a <code>DEFAULT nextval(...)</code>. Identity columns, since PostgreSQL 10, do the same in standard SQL and tie the sequence to the column more cleanly.</p>
<p><code>GENERATED ALWAYS</code> rejects ids supplied by the application unless the insert says <code>OVERRIDING SYSTEM VALUE</code>; <code>BY DEFAULT</code> accepts them. Use <code>bigint</code>: an <code>int</code> id runs out at about 2.1 billion.</p>`,
        code: `CREATE TABLE a (id serial PRIMARY KEY);                            -- old style
CREATE TABLE b (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);

INSERT INTO b (id) VALUES (100);
-- ERROR: cannot insert a non-DEFAULT value into column "id"
INSERT INTO b (id) OVERRIDING SYSTEM VALUE VALUES (100);  -- allowed`,
        blocks: [seq('34'), ...values({ ...used(1, 2, 3, 5, 7, 10), 4: 'gap', 6: 'gap', 8: 'gap', 9: 'gap' })],
        rows: [
          r('serial', 'int + sequence + DEFAULT', 'neutral', 'old'),
          r('GENERATED ALWAYS AS IDENTITY', 'standard; rejects manual ids', 'live', 'use'),
          r('GENERATED BY DEFAULT', 'accepts manual ids', 'neutral', 'option'),
        ],
      },
      {
        title: 'When you truly need no gaps',
        body: `<p>Some numbers must not skip, such as invoice numbers in many countries. A sequence cannot give that. Keep the counter in an ordinary row instead and increase it inside the same transaction that writes the invoice.</p>
<p>The <code>UPDATE</code> locks the counter row until <code>COMMIT</code>, and a rollback undoes the increase, so there are no gaps. The price is that invoices are created strictly one at a time.</p>`,
        code: `CREATE TABLE invoice_counter (n bigint NOT NULL);
INSERT INTO invoice_counter VALUES (0);

BEGIN;
UPDATE invoice_counter SET n = n + 1 RETURNING n;  -- locks the row
INSERT INTO invoices (number, ...) VALUES (<n>, ...);
COMMIT;`,
        blocks: [seq('34'), ...values({ ...used(1, 2, 3, 5, 7, 10), 4: 'gap', 6: 'gap', 8: 'gap', 9: 'gap' })],
        rows: [
          r('sequence', 'fast, never waits, gaps', 'neutral', 'ids'),
          r('counter row', 'no gaps, one transaction at a time', 'warning', 'invoices'),
        ],
      },
      {
        title: 'Sequences and logical replication',
        body: `<p>Streaming replicas copy sequences along with everything else, because they replay the WAL. Logical replication, which sends row changes, did not copy sequence values in PostgreSQL 14 to 18. After switching to a logical replica, its sequences start where they were, and the next inserts collide with existing ids unless you move them ahead with <code>setval()</code>.</p>
<p>PostgreSQL 19 can publish sequences: <code>CREATE PUBLICATION … FOR ALL SEQUENCES</code>, then <code>ALTER SUBSCRIPTION … REFRESH SEQUENCES</code> on the subscriber copies their values.</p>`,
        code: `-- before switching over to a logical replica (14 to 18):
SELECT setval('orders_id_seq', (SELECT max(id) FROM orders) + 1000);

-- PostgreSQL 19
CREATE PUBLICATION all_seqs FOR ALL SEQUENCES;`,
        blocks: [seq('34', true), ...values({ ...used(1, 2, 3, 5, 7, 10), 4: 'gap', 6: 'gap', 8: 'gap', 9: 'gap' })],
        rows: [
          r('streaming replica', 'sequences follow through WAL', 'live', 'copied'),
          r('logical replica, 14 to 18', 'not copied: setval() before switching', 'warning', 'manual'),
          r('logical replica, 19', 'ALL SEQUENCES, REFRESH SEQUENCES', 'live', 'copied'),
        ],
      },
    ],
  },
  takeaways: [
    'Identity and serial columns take their values from a sequence; nextval() is never rolled back, so rollbacks and failed inserts leave gaps.',
    'INSERT … ON CONFLICT takes a value even when it updates; with CACHE, sessions reserve blocks of values, which interleave and get lost on disconnect.',
    'A sequence logs 32 values ahead in the WAL, so a crash or failover can skip up to 32 numbers; values are never reused.',
    'For gapless numbers use a counter row updated in the same transaction. Logical replication copies sequences only from PostgreSQL 19.',
  ],
  further: [
    {
      label: 'Sequence manipulation functions',
      href: 'https://www.postgresql.org/docs/current/functions-sequence.html',
    },
    { label: 'CREATE SEQUENCE: CACHE', href: 'https://www.postgresql.org/docs/current/sql-createsequence.html' },
    { label: 'CREATE TABLE: identity columns', href: 'https://www.postgresql.org/docs/current/sql-createtable.html' },
  ],
};
