import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the back floor is PostgreSQL's WAL, one tile per transaction (w1…w7, labelled with the change it made),
 * with a second row for replication slots: a flat marker under the first transaction its reader has not
 * confirmed (demo, then dbz, then obx). Front floors are Kafka topics, one tile per offset: shop.public.orders
 * (e0…e5, labelled op + order) and outbox.event.order (b0). Pillars: checkout (writes SQL), search (reads),
 * and the Debezium connectors.
 */

const T1_X = 1;
const T1_Y = 5;
const T2_X = 3;
const T2_Y = 8;

const checkout = (focus = false) => pillar('checkout', 1.5, -1.8, 'checkout', { kind: M.other, focus });
const search = (focus = false) => pillar('search', T1_X + 6.4, T1_Y + 0.1, 'search', { kind: M.consumer, focus });
const dbz = (focus = false) => pillar('dbzc', 10, 3.6, 'debezium', { kind: M.producer, focus });
const obx = (focus = false) => pillar('obxc', T2_X - 1.2, T2_Y + 0.1, 'outbox', { kind: M.producer, focus });

/** WAL transaction on tile `t`. */
const wal = (t: number, label: string, kind: Block['kind'] = M.record, focus = false) =>
  tup(`w${t}`, t, kind, label, { focus });
/** A slot marker under tile `t` of the WAL (the first transaction it has not confirmed). */
const slot = (id: string, t: number, focus = false) => tup(id, t, M.offset, id, { y0: 1, focus });
/** An event at offset `o` of shop.public.orders. */
const ev = (o: number, label: string, focus = false) =>
  tup(`e${o}`, o + 1, M.message, label, { x0: T1_X, y0: T1_Y, focus });

const pts = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });
const sees = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'sees' });

const wal_42 = () => wal(1, 'INS');
const wal_43 = () => wal(2, 'INS');
const wal_44 = () => wal(3, 'INS', M.gone);

export const lesson: Lesson = {
  slug: 'change-data-capture',
  module: 'events',
  title: 'Reading events from the database log',
  summary:
    'Instead of asking the database what changed, read the log it already writes. Watch PostgreSQL decode committed transactions from its WAL through a replication slot, Debezium turn each one into a Kafka event, a stopped connector hold WAL on disk, and the outbox read the same way. This is change data capture, built on logical decoding.',
  minutes: 12,
  versions: 'PostgreSQL 14 to 18, Debezium 3.7',
  prerequisites: ['Saving and publishing in one step', 'Same key, same order', 'The WAL (PostgreSQL course)'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 2, label: 'postgres WAL · a transaction per tile', rowLabels: ['WAL', 'slot'] },
      {
        x: T1_X,
        y: T1_Y,
        cols: 6,
        rows: 1,
        label: 'shop.public.orders · p0',
        colLabels: ['0', '1', '2', '3', '4', '5'],
      },
      { x: T2_X, y: T2_Y, cols: 3, rows: 1, label: 'outbox.event.order', colLabels: ['0', '1', '2'] },
    ],
    legend: legend(
      ['record', 'WAL transaction'],
      ['gone', 'rolled back'],
      ['offset', 'slot position'],
      ['message', 'change event'],
      ['other', 'app'],
      ['producer', 'connector'],
      ['consumer', 'consumer'],
    ),
    inspector: {
      title: 'Slot and events',
      hint: 'from <code>pg_replication_slots</code> and the Kafka topics; LSNs are examples',
      columns: ['what', 'value', 'meaning'],
    },
    steps: [
      {
        title: 'Polling sees only the latest state',
        body: `<p>The search service must hear about every change to <code>orders</code>. The obvious way is to poll: every 10 seconds, ask for rows whose <code>updated_at</code> moved. It misses things. A row deleted between two polls leaves nothing to find, a row updated twice shows only its last state, and each poll is one more query on the database.</p>
<p><em>Change data capture</em> (CDC) instead turns every committed insert, update and delete into an event, in commit order.</p>`,
        code: `SELECT id, status, updated_at
FROM orders
WHERE updated_at > '2026-12-16 10:00:00'
ORDER BY updated_at;
-- a deleted row never appears here`,
        lang: 'sql',
        blocks: [checkout(), wal_42(), search(true)],
        rows: [
          row(['poll interval', '10 s', 'changes in between are merged'], 'warning', 'polling'),
          row(['deleted rows', 'invisible', 'nothing left to select'], 'dead', 'missed'),
        ],
      },
      {
        title: 'The WAL already lists every change',
        body: `<p>PostgreSQL writes every change to its write-ahead log, the WAL, before it changes the table files. The default <code>wal_level</code>, <code>replica</code>, records enough for crash recovery and physical replicas. With <code>logical</code> it also records what is needed to rebuild each changed row.</p>
<p>Turning WAL records back into row changes is <em>logical decoding</em>. Here the WAL holds one transaction so far: the insert of order 42. Changing <code>wal_level</code> needs a server restart.</p>`,
        code: `ALTER SYSTEM SET wal_level = logical;
-- restart the server, then:
SHOW wal_level;  -- logical`,
        lang: 'sql',
        blocks: [checkout(), wal(1, 'INS', M.record, true), search()],
        rows: [
          row(['wal_level', 'logical', 'row data in the WAL'], 'live', 'setting'),
          row(['WAL', '1 transaction', 'INSERT order 42'], 'chunk', 'written'),
        ],
      },
      {
        title: 'A slot keeps the reader’s place',
        body: `<p>A WAL reader needs a bookmark that survives restarts. A <em>replication slot</em> is that bookmark, kept by PostgreSQL: it names an output plugin that formats the changes, and remembers how far its reader has confirmed. <code>test_decoding</code> is a demo plugin that prints changes as text.</p>
<p>The slot starts at the current end of the WAL, so it never shows order 42. Checkout inserts order 43, and peeking shows it decoded: table, operation and every column value.</p>`,
        code: `SELECT pg_create_logical_replication_slot('demo', 'test_decoding');
INSERT INTO orders (id, status) VALUES (43, 'placed');
SELECT data FROM pg_logical_slot_peek_changes('demo', NULL, NULL);
-- BEGIN 812
-- table public.orders: INSERT: id[integer]:43 status[text]:'placed'
-- COMMIT 812`,
        lang: 'sql',
        blocks: [checkout(true), wal_42(), wal(2, 'INS', M.record, true), slot('demo', 2, true), search()],
        links: [sees('demo', 'w2')],
        rows: [
          row(['slot demo', 'test_decoding', 'starts after order 42'], 'redirect', 'slot'),
          row(['decoded', 'INSERT order 43', 'peek reads without confirming'], 'chunk', 'pending'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'A second session inserts order 44 and rolls back. Its rows are in the WAL. What does peeking at slot <code>demo</code> show for it?',
          options: ['Nothing at all', 'Its INSERT, then an abort line', 'Its INSERT, marked as rolled back'],
          answer: 0,
          explain:
            'Logical decoding hands a transaction to the plugin only when it decodes the commit, and a transaction that rolled back is never decoded.',
        },
        title: 'Only committed changes come out',
        body: `<p>Decoding works per transaction. PostgreSQL passes a transaction's changes to the plugin when it decodes the commit, and concurrent transactions come out in commit order. A transaction that rolls back is never decoded at all.</p>
<p>A second session inserts order 44 and rolls back. Its rows are in the WAL, but the slot emits nothing for them. With default settings a reader never sees an undone change or half a transaction.</p>`,
        code: `BEGIN;
INSERT INTO orders (id, status) VALUES (44, 'placed');
ROLLBACK;
SELECT count(*) FROM pg_logical_slot_peek_changes('demo', NULL, NULL);
-- 3: still BEGIN, INSERT 43, COMMIT
SELECT pg_drop_replication_slot('demo');  -- done with the demo`,
        lang: 'sql',
        blocks: [checkout(), wal_42(), wal_43(), wal(3, 'INS', M.gone, true), slot('demo', 2), search()],
        links: [sees('demo', 'w2')],
        rows: [
          row(['order 43', 'committed', 'decoded'], 'chunk', 'pending'),
          row(['order 44', 'rolled back', 'never decoded'], 'dead', 'skipped'),
        ],
      },
      {
        title: 'Debezium turns changes into events',
        body: `<p>Debezium's PostgreSQL connector does this for real. It runs in <em>Kafka Connect</em>, Kafka's service for connectors that copy data into or out of Kafka. It uses a slot named <code>debezium</code> with PostgreSQL's built-in <code>pgoutput</code> plugin, and writes each change to a topic named prefix, schema and table.</p>
<p>On its first start it snapshots the rows that already exist, as read events (<code>r</code>), then streams from its slot.</p>`,
        code: `curl -X POST -H "Content-Type: application/json" localhost:8083/connectors -d '{
  "name": "shop-orders",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "plugin.name": "pgoutput",
    "database.hostname": "db", "database.port": "5432", "database.dbname": "shop",
    "database.user": "debezium", "database.password": "dbz",
    "topic.prefix": "shop",
    "table.include.list": "public.orders"
  }
}'`,
        lang: 'shell',
        blocks: [
          checkout(),
          wal_42(),
          wal_43(),
          wal_44(),
          slot('dbz', 4, true),
          dbz(true),
          ev(0, 'r 42', true),
          ev(1, 'r 43', true),
          search(),
        ],
        links: [pts('dbzc', 'e1')],
        rows: [
          row(['slot debezium', 'pgoutput', 'created at the end of the WAL'], 'redirect', 'slot'),
          row(['plugin.name', 'pgoutput', 'set it: the default is decoderbufs'], 'neutral', 'setting'),
          row(['shop.public.orders', '2 events', 'snapshot of orders 42, 43'], 'live', 'op r'),
        ],
      },
      {
        title: 'One event per row change',
        body: `<p>Checkout marks order 43 paid. The connector decodes the committed update and writes one event with <code>op</code> <code>u</code>, an <code>after</code> with the new row, a <code>before</code>, and a <code>source</code> naming the table, transaction and log position.</p>
<p>By default <code>before</code> is empty for an update that keeps the primary key; <code>REPLICA IDENTITY FULL</code> on the table makes PostgreSQL log the whole old row. The event key is the primary key, so events for one order stay in one partition, in order.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic shop.public.orders --from-beginning
# … "payload": {"before": null,
#    "after": {"id": 43, "status": "paid"}, "op": "u", …}`,
        lang: 'shell',
        blocks: [
          checkout(true),
          wal_42(),
          wal_43(),
          wal_44(),
          wal(4, 'UPD', M.record, true),
          slot('dbz', 4),
          dbz(),
          ev(0, 'r 42'),
          ev(1, 'r 43'),
          ev(2, 'u 43', true),
          search(),
        ],
        links: [sees('dbzc', 'w4'), pts('dbzc', 'e2'), sees('search', 'e2')],
        rows: [
          row(['op', 'u', 'c insert, u update, d delete, r snapshot'], 'live', 'event'),
          row(['after', '{"id": 43, "status": "paid"}', 'the row after the change'], 'live', 'event'),
          row(['key', '{"id": 43}', 'same order, same partition'], 'key', 'key'),
        ],
      },
      {
        title: 'The confirm lets the WAL go',
        body: `<p>After it processes an event, the connector reports its log position to PostgreSQL, and the slot's <code>confirmed_flush_lsn</code> moves past transaction 4. The slot's <code>restart_lsn</code> is the oldest WAL it may still need.</p>
<p>WAL older than every slot's <code>restart_lsn</code> is free to go. PostgreSQL recycles it at a checkpoint, in whole 16 MB segment files by default, so the oldest kept WAL trails the slot a little: transaction 4 is still on disk.</p>`,
        code: `SELECT slot_name, plugin, active, restart_lsn, confirmed_flush_lsn
FROM pg_replication_slots;
-- debezium | pgoutput | t | 0/3A001F0 | 0/3A00428`,
        lang: 'sql',
        blocks: [
          checkout(),
          wal(4, 'UPD'),
          slot('dbz', 5, true),
          dbz(),
          ev(0, 'r 42'),
          ev(1, 'r 43'),
          ev(2, 'u 43'),
          search(),
        ],
        rows: [
          row(['confirmed_flush_lsn', '0/3A00428', 'connector has everything up to here'], 'redirect', 'confirmed'),
          row(['restart_lsn', '0/3A001F0', 'oldest WAL still kept'], 'redirect', 'kept'),
          row(['transactions 1–3', 'recycled', 'no slot needs them'], 'dead', 'removed'),
        ],
      },
      {
        title: 'A stopped connector holds the WAL',
        body: `<p>Kafka Connect goes down for a weekend. Checkout keeps writing, and the slot keeps every WAL file from its <code>restart_lsn</code> on, because nobody has confirmed them. A slot persists across restarts and knows nothing about whether its reader will return, so <code>pg_wal</code> grows until the disk is full.</p>
<p><code>max_slot_wal_keep_size</code> caps what a slot may hold; it is unlimited (<code>-1</code>) by default. Past the cap PostgreSQL invalidates the slot, and the connector needs a new slot and a fresh snapshot.</p>`,
        code: `SELECT slot_name, active, wal_status,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS held
FROM pg_replication_slots;
-- debezium | f | extended | 38 GB`,
        lang: 'sql',
        blocks: [
          checkout(true),
          wal(4, 'UPD'),
          wal(5, 'UPD', M.record, true),
          wal(6, 'INS', M.record, true),
          slot('dbz', 5, true),
          ev(0, 'r 42'),
          ev(1, 'r 43'),
          ev(2, 'u 43'),
          search(),
        ],
        rows: [
          row(['active', 'false', 'no connector attached'], 'warning', 'stopped'),
          row(['held', '38 GB', 'WAL kept for this slot'], 'warning', 'growing'),
          row(['max_slot_wal_keep_size', '-1', 'no limit (default)'], 'neutral', 'setting'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'The connector comes back online. Which WAL transaction becomes its first new event?',
          answer: 'w5',
          explain:
            'The slot has confirmed everything up to transaction 4, so streaming resumes at transaction 5, the update that ships order 43, which becomes event <code>u 43</code> at offset 3.',
        },
        title: 'Back online, it catches up',
        body: `<p>The connector restarts and resumes from its slot. It decodes the two transactions it missed, order 43 shipped and order 45 placed, writes their events, and confirms. Its slot moves to the end of the WAL, and the held files can go.</p>
<p>A clean stop loses nothing. A crash can repeat a little: Kafka Connect records the connector's offsets only every so often, so after a crash it may write some events again. Consumers of CDC topics still deduplicate.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic shop.public.orders --offset 3 --partition 0
# … "after": {"id": 43, "status": "shipped"}, "op": "u" …
# … "after": {"id": 45, "status": "placed"}, "op": "c" …`,
        lang: 'shell',
        blocks: [
          checkout(),
          wal(6, 'INS'),
          slot('dbz', 7, true),
          dbz(true),
          ev(0, 'r 42'),
          ev(1, 'r 43'),
          ev(2, 'u 43'),
          ev(3, 'u 43', true),
          ev(4, 'c 45', true),
          search(),
        ],
        links: [pts('dbzc', 'e4'), sees('search', 'e3')],
        rows: [
          row(['active', 'true', 'connector attached'], 'live', 'streaming'),
          row(['shop.public.orders', '+2 events', 'orders 43 and 45'], 'live', 'caught up'),
          row(['held', 'a few MB', 'freed at the next checkpoint'], 'redirect', 'confirmed'),
        ],
      },
      {
        title: 'The outbox, read from the log',
        body: `<p>CDC replaces the outbox relay. A second connector, with its own slot, reads only the <code>outbox</code> table and applies Debezium's <em>outbox event router</em>, a transformation that turns each inserted outbox row into a plain event: <code>aggregateid</code> becomes the key, <code>payload</code> the value, and the topic is <code>outbox.event.</code> plus <code>aggregatetype</code>.</p>
<p>Checkout's transaction for order 46 reaches both: the outbox slot has confirmed it, the orders slot is still on it. The router ignores deletes on the outbox, so old rows can be cleared at any time.</p>`,
        code: `curl -X PUT -H "Content-Type: application/json" \\
  localhost:8083/connectors/shop-outbox/config -d '{
  "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
  "plugin.name": "pgoutput", "slot.name": "outbox",
  "publication.name": "outbox_pub", "topic.prefix": "shop-outbox",
  "table.include.list": "public.outbox",
  "transforms": "outbox",
  "transforms.outbox.type": "io.debezium.transforms.outbox.EventRouter"
}'
# plus the database.* settings from step 5`,
        lang: 'shell',
        blocks: [
          checkout(true),
          wal(6, 'INS'),
          wal(7, 'INS', M.record, true),
          slot('dbz', 7),
          slot('obx', 8, true),
          dbz(),
          obx(true),
          ev(0, 'r 42'),
          ev(1, 'r 43'),
          ev(2, 'u 43'),
          ev(3, 'u 43'),
          ev(4, 'c 45'),
          ev(5, 'c 46', true),
          tup('b0', 1, M.message, '46', { x0: T2_X, y0: T2_Y, focus: true }),
          search(),
        ],
        links: [sees('dbz', 'w7'), pts('dbzc', 'e5'), pts('obxc', 'b0')],
        rows: [
          row(['slot outbox', 'own slot', 'each connector needs its own'], 'redirect', 'slot'),
          row(['outbox.event.order', 'key 46', 'value: the payload column'], 'live', 'event'),
          row(['outbox deletes', 'ignored', 'only inserts become events'], 'neutral', 'router'),
        ],
      },
    ],
  },
  takeaways: [
    'Change data capture turns every committed insert, update and delete into an event, in commit order, without polling.',
    'PostgreSQL provides it through logical decoding (wal_level = logical) and a logical replication slot with an output plugin such as pgoutput.',
    'Debezium writes one event per row change, with before, after, op and source, to a topic per table, keyed by the primary key.',
    'A slot keeps WAL until its reader confirms. A stopped connector makes pg_wal grow; cap it with max_slot_wal_keep_size and watch pg_replication_slots.',
    "Debezium's outbox event router reads the outbox table from the WAL, so no relay has to poll it.",
  ],
  further: [
    {
      label: 'PostgreSQL: logical decoding concepts',
      href: 'https://www.postgresql.org/docs/current/logicaldecoding-explanation.html',
    },
    {
      label: 'PostgreSQL: logical decoding examples',
      href: 'https://www.postgresql.org/docs/current/logicaldecoding-example.html',
    },
    {
      label: 'Debezium: PostgreSQL connector',
      href: 'https://debezium.io/documentation/reference/stable/connectors/postgresql.html',
    },
    {
      label: 'Debezium: outbox event router',
      href: 'https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html',
    },
  ],
};
