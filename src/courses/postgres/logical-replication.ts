import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage, back to front: the orders table on the publisher, the stream of decoded row changes, and the
 * orders table on the subscriber. A replication slot on the publisher (pillar) remembers how far the
 * subscriber has confirmed. Rows are labelled with their id. Arrows show changes flowing to the subscriber.
 */

const PUB = { x0: 0, y0: 0 };
const STREAM = { x0: 1, y0: 3 };
const SUB = { x0: 2, y0: 6 };

const pub = (ids: string[], focus: string[] = []): Block[] =>
  ids.map((id, i) => tup(`p${id}`, i + 1, 'live', id, { ...PUB, focus: focus.includes(id) }));
const sub = (ids: string[], opts: { focus?: string[]; conflict?: string[] } = {}): Block[] =>
  ids.map((id, i) =>
    tup(`s${id}`, i + 1, opts.conflict?.includes(id) ? 'dead' : 'chunk', id, {
      ...SUB,
      focus: opts.focus?.includes(id),
    }),
  );
const stream = (changes: string[], focus: number[] = []): Block[] =>
  changes.map((c, i) => tup(`c${i + 1}`, i + 1, 'new', c, { ...STREAM, focus: focus.includes(i + 1) }));
const slot = (label = 'slot · confirmed', focus = false): Block =>
  pillar('slot', -1.6, 0.4, label, { kind: 'header', h: 1.2, focus });
const flow = (pairs: [string, string][]): Link[] =>
  pairs.map(([a, b]) => ({ id: `${a}-${b}`, from: a, to: b, kind: 'sees' }));

const r = (what: string, detail: string, state: InspectorRow['state'] = 'neutral', label = 'note') =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'logical-replication',
  module: 'ops',
  title: 'Copying changes, not pages',
  summary:
    'Streaming replication copies the whole cluster byte for byte. Logical replication sends row changes for the tables you choose to an ordinary, writable database, even one on another major version. Watch a subscription copy a table, then stream inserts, updates and deletes, and stop on a conflict. These are publications and subscriptions.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['A copy that follows along', 'Write the diary first'],
  scene: {
    floors: [
      { x: PUB.x0, y: PUB.y0, cols: 4, rows: 1, numbers: false, label: 'publisher · orders' },
      { x: STREAM.x0, y: STREAM.y0, cols: 4, rows: 1, numbers: false, label: 'decoded changes' },
      { x: SUB.x0, y: SUB.y0, cols: 4, rows: 1, numbers: false, label: 'subscriber · orders' },
    ],
    legend: [
      { kind: 'live', label: 'row on the publisher' },
      { kind: 'new', label: 'row change in flight' },
      { kind: 'chunk', label: 'row on the subscriber' },
      { kind: 'dead', label: 'conflicting row' },
      { kind: 'header', label: 'replication slot' },
    ],
    inspector: {
      title: 'Replication',
      hint: 'publisher on 17, subscriber on 18, for example',
      columns: ['piece', 'detail'],
    },
    steps: [
      {
        title: 'Physical and logical',
        body: `<p>Streaming replication, from Module 05, ships WAL as it is: the standby becomes a byte-for-byte copy of the whole cluster, read-only, on the same major version. <em>Logical replication</em> decodes the WAL into row changes, such as "insert this row into orders", and sends only the tables you choose.</p>
<p>The receiving side is an ordinary database: it can have other tables, other indexes, its own writes, and a different major version.</p>`,
        code: `-- physical: whole cluster, same version, read-only standby
-- logical: chosen tables, any recent version, writable subscriber`,
        blocks: [...pub(['1', '2', '3'])],
        rows: [
          r('streaming (physical)', 'WAL bytes, whole cluster, same version', 'neutral', 'physical'),
          r('logical', 'row changes, chosen tables, any version', 'live', 'logical'),
        ],
      },
      {
        title: 'A publication names the tables',
        body: `<p>On the source database, a <em>publication</em> lists what to send: some tables, all tables, or all tables in a schema, and which operations. The publisher needs <code>wal_level = logical</code> so its WAL carries enough detail to rebuild rows; PostgreSQL 19 can switch that on by itself when a slot needs it.</p>
<p>To send updates and deletes, each table needs a <em>replica identity</em>, normally its primary key, so the subscriber can find the row to change.</p>`,
        code: `-- publisher
ALTER SYSTEM SET wal_level = logical;   -- restart (18 and earlier)
CREATE PUBLICATION orders_pub FOR TABLE orders;

SELECT relreplident FROM pg_class WHERE relname = 'orders';  -- d: primary key`,
        blocks: [...pub(['1', '2', '3'], ['1', '2', '3'])],
        rows: [
          r('publication', 'orders_pub: table orders', 'live', 'pub'),
          r('replica identity', 'primary key (default)', 'neutral', 'needed'),
        ],
      },
      {
        title: 'A subscription copies, then follows',
        body: `<p>On the target, <code>CREATE SUBSCRIPTION</code> connects to the publisher and creates a <em>replication slot</em> there, which remembers how far this subscriber has confirmed. Then it copies the existing rows of each table from a snapshot.</p>
<p>When the copy is done, it switches to streaming changes from the slot, starting exactly where the snapshot ended, so nothing is missed or applied twice.</p>`,
        code: `-- subscriber (the table must already exist there)
CREATE TABLE orders (id bigint PRIMARY KEY, total int);
CREATE SUBSCRIPTION orders_sub
  CONNECTION 'host=db1 dbname=shop user=replicator'
  PUBLICATION orders_pub;`,
        blocks: [
          slot('slot · created', true),
          ...pub(['1', '2', '3']),
          ...sub(['1', '2', '3'], { focus: ['1', '2', '3'] }),
        ],
        links: flow([
          ['p1', 's1'],
          ['p2', 's2'],
          ['p3', 's3'],
        ]),
        rows: [
          r('initial copy', 'rows 1, 2, 3 from a snapshot', 'chunk', 'copy'),
          r('slot', 'created on the publisher', 'neutral', 'slot'),
        ],
      },
      {
        title: 'Changes flow as row operations',
        ask: {
          kind: 'choose',
          prompt:
            'On the publisher, a transaction inserts a row into <code>orders</code> and then rolls back. What does the subscriber apply from it?',
          options: [
            'The insert, followed by a delete that undoes it',
            'The insert, kept but marked as uncommitted',
            'Nothing, because only committed changes are applied',
          ],
          answer: 2,
          explain:
            'Logical replication sends committed transactions in commit order, so a transaction that rolls back leaves no change on the subscriber.',
        },
        body: `<p>The publisher's walsender decodes committed transactions from the WAL into row changes and sends them in commit order. On the subscriber, an apply worker turns each one into an ordinary insert, update or delete.</p>
<p>Here row 4 is inserted, row 2 updated and row 3 deleted on the publisher. Uncommitted work is never sent: a transaction that rolls back produces no changes on the subscriber.</p>`,
        code: `-- publisher
INSERT INTO orders VALUES (4, 70);
UPDATE orders SET total = 55 WHERE id = 2;
DELETE FROM orders WHERE id = 3;`,
        blocks: [
          slot(),
          ...pub(['1', '2', '4'], ['2', '4']),
          ...stream(['INS4', 'UPD2', 'DEL3'], [1, 2, 3]),
          ...sub(['1', '2', '3'], { focus: ['2', '3'] }),
        ],
        links: flow([
          ['c1', 's1'],
          ['c2', 's2'],
          ['c3', 's3'],
        ]),
        rows: [
          r('INSERT 4', 'sent after COMMIT', 'new', 'change'),
          r('UPDATE 2', 'found by primary key on the subscriber', 'new', 'change'),
          r('DELETE 3', 'found by primary key', 'new', 'change'),
        ],
      },
      {
        title: 'What does not travel',
        body: `<p>Logical replication carries row changes, not the schema. <code>ALTER TABLE</code> and other DDL are not replicated: add a column on the subscriber first, then on the publisher. Large objects are not replicated, and sequence values were not before PostgreSQL 19.</p>
<p><code>TRUNCATE</code> is replicated. Because only rows travel, the subscriber can have different indexes, extra columns with defaults, and tables of its own.</p>`,
        code: `-- schema change: subscriber first, then publisher
-- subscriber
ALTER TABLE orders ADD COLUMN note text;
-- publisher
ALTER TABLE orders ADD COLUMN note text;`,
        blocks: [slot(), ...pub(['1', '2', '4']), ...sub(['1', '2', '4'])],
        rows: [
          r('DDL', 'not replicated: apply on both sides', 'warning', 'manual'),
          r('sequences', 'replicated only from 19', 'neutral', 'version'),
          r('TRUNCATE', 'replicated', 'live', 'yes'),
        ],
      },
      {
        title: 'A conflict stops the stream',
        ask: {
          kind: 'choose',
          prompt:
            'The subscriber already has a row with id 5, and the publisher inserts its own id 5. What does the apply worker do?',
          options: [
            `It overwrites the subscriber's row with the new one`,
            'It skips the insert and carries on with the next change',
            'It raises an error and replication stops until someone resolves it',
          ],
          answer: 2,
          explain: `The insert violates the subscriber's primary key, which is an error, so replication stops until a person fixes the data or skips the transaction.`,
        },
        body: `<p>The subscriber is writable, so someone inserts a row with id 5 there directly. Then the publisher inserts its own id 5. Applying it violates the subscriber's primary key, the apply worker errors out, and replication stops until the conflict is resolved by hand.</p>
<p>Meanwhile the slot on the publisher keeps every WAL file the subscriber has not confirmed, exactly as with physical slots. A stuck subscription can fill the publisher's disk.</p>`,
        code: `-- subscriber log
-- ERROR: duplicate key value violates unique constraint "orders_pkey"
-- DETAIL: Key (id)=(5) already exists.

-- publisher: how much WAL the slot holds back
SELECT slot_name, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn))
FROM pg_replication_slots;`,
        blocks: [
          slot('slot · stuck', true),
          ...pub(['1', '2', '4', '5'], ['5']),
          ...stream(['INS5'], [1]),
          ...sub(['1', '2', '4', '5'], { conflict: ['5'] }),
        ],
        links: flow([['c1', 's5']]),
        rows: [
          r('INSERT 5', 'duplicate key on the subscriber', 'dead', 'conflict'),
          r('slot', 'retains WAL until resolved', 'warning', 'disk'),
        ],
      },
      {
        title: 'What it is used for',
        body: `<p>Upgrades with little downtime: replicate to a new cluster on the next major version, then switch the application over. Feeding a reporting database with a few tables, merging several databases into one, or sending changes to other systems through logical decoding.</p>
<p>Since PostgreSQL 17, <code>pg_createsubscriber</code> turns a physical standby into a logical replica without a fresh copy, and logical slots can be synchronized to a standby so they survive a failover.</p>`,
        code: `-- PostgreSQL 17 and later: slots that follow a failover
CREATE SUBSCRIPTION orders_sub CONNECTION '...' PUBLICATION orders_pub
  WITH (failover = true);

SELECT subname, received_lsn, latest_end_time FROM pg_stat_subscription;`,
        blocks: [slot('slot · confirmed'), ...pub(['1', '2', '4', '5']), ...sub(['1', '2', '4', '5'])],
        rows: [
          r('major upgrades', 'replicate to the new version, switch over', 'live', 'use'),
          r('reporting, consolidation', 'chosen tables only', 'live', 'use'),
          r('failover slots (17+)', 'logical slots survive a primary failover', 'neutral', '17+'),
        ],
      },
    ],
  },
  takeaways: [
    'Logical replication decodes WAL into row changes for chosen tables and applies them on an ordinary, writable database, possibly a newer major version.',
    'A publication lists tables; a subscription creates a slot on the publisher, copies existing rows from a snapshot, then streams committed changes in commit order.',
    'UPDATE and DELETE need a replica identity, normally the primary key. DDL is not replicated; sequences only from PostgreSQL 19.',
    'A conflict on the subscriber stops replication, and the slot keeps WAL on the publisher until it is resolved.',
  ],
  further: [
    { label: 'Logical replication', href: 'https://www.postgresql.org/docs/current/logical-replication.html' },
    { label: 'Restrictions', href: 'https://www.postgresql.org/docs/current/logical-replication-restrictions.html' },
    { label: 'Conflicts', href: 'https://www.postgresql.org/docs/current/logical-replication-conflicts.html' },
  ],
};
