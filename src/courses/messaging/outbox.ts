import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: two PostgreSQL tables and one Kafka partition. Back: the `orders` table, one tile per row (o41…o44).
 * Middle: the `outbox` table, one tile per waiting event (x43, x44). Front: the Kafka topic `orders`, one tile
 * per offset (k0…k3). Labels are order numbers. Pillars: checkout (writes orders), the relay (reads the outbox
 * and publishes) and billing (consumes).
 */

const OUT_Y = 3;
const TOPIC_X = 3;
const TOPIC_Y = 6;

const checkout = (focus = false) => pillar('checkout', 1.5, -1.8, 'checkout', { kind: M.producer, focus });
const relay = (focus = false) => pillar('relay', 4.8, OUT_Y + 0.1, 'relay', { kind: M.producer, focus });
const billing = (focus = false) =>
  pillar('billing', TOPIC_X + 5.4, TOPIC_Y + 0.1, 'billing', { kind: M.consumer, focus });

const order = (n: number, t: number, kind: Block['kind'] = M.other, focus = false) =>
  tup(`o${n}`, t, kind, String(n), { focus });
const outRow = (n: number, t: number, kind: Block['kind'] = M.record, focus = false) =>
  tup(`x${n}`, t, kind, String(n), { y0: OUT_Y, focus });
const event = (offset: number, n: number, kind: Block['kind'] = M.message, focus = false) =>
  tup(`k${offset}`, offset + 1, kind, String(n), { x0: TOPIC_X, y0: TOPIC_Y, focus });

const pts = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });
const sees = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'sees' });

export const lesson: Lesson = {
  slug: 'outbox',
  module: 'events',
  title: 'Saving and publishing in one step',
  summary:
    'Saving an order and publishing its event are two writes to two systems, and a crash between them loses an event or invents one. Watch the event become a row written in the same transaction as the order, a relay publish it, and a crash produce a duplicate that the consumer drops. This is the transactional outbox.',
  minutes: 11,
  versions: 'PostgreSQL 14 to 18, Kafka 4.2 to 4.4',
  prerequisites: ['Making the consumer safe to repeat', 'One event, many listeners', 'BEGIN, COMMIT and ROLLBACK'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'orders table' },
      { x: 0, y: OUT_Y, cols: 4, rows: 1, numbers: false, label: 'outbox table' },
      {
        x: TOPIC_X,
        y: TOPIC_Y,
        cols: 5,
        rows: 1,
        label: 'kafka · orders · p0',
        colLabels: ['0', '1', '2', '3', '4'],
      },
    ],
    legend: legend(
      ['producer', 'writer'],
      ['other', 'order row'],
      ['record', 'outbox row'],
      ['inflight', 'uncommitted'],
      ['message', 'event'],
      ['gone', 'rolled back, skipped'],
      ['consumer', 'consumer'],
    ),
    inspector: {
      title: 'Database and topic',
      hint: 'rows from <code>psql</code>, events from <code>kafka-console-consumer.sh</code>',
      columns: ['where', 'item', 'detail'],
    },
    steps: [
      {
        title: 'Two writes, two systems',
        body: `<p>When a customer pays, checkout must insert the order into PostgreSQL and publish <code>OrderPlaced</code> to Kafka, so billing can charge the card. Doing both from application code is a <em>dual write</em>: one fact written to two systems that share no transaction.</p>
<p>PostgreSQL can commit or roll back its own rows together, but it cannot make a Kafka send part of that decision. Whichever write checkout does first, there is a moment when one has happened and the other has not.</p>`,
        code: `BEGIN;
INSERT INTO orders (id, total) VALUES (41, 59.90);
COMMIT;
-- then, in application code: send OrderPlaced 41 to Kafka`,
        lang: 'sql',
        blocks: [checkout(true), order(41, 1, M.inflight, true), billing()],
        rows: [
          row(['orders', 'id 41', 'inside the transaction'], 'new', 'writing'),
          row(['topic orders', '—', 'nothing sent yet'], 'unused', 'empty'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Order 41 commits. Then a deploy kills checkout before its Kafka send runs. What happens to <code>OrderPlaced 41</code>?',
          options: ['The restarted checkout sends it', 'PostgreSQL rolls order 41 back', 'It is never sent'],
          answer: 2,
          explain:
            'The committed order is durable, but nothing on disk records that its event was still due, so no process will ever send it.',
        },
        title: 'Crash after COMMIT: event lost',
        body: `<p>The order commits. Then a deploy kills the checkout process before its send to Kafka runs. Order 41 is in the database, the customer has paid, and no event exists. Billing never hears of it.</p>
<p>A retry loop in the same process does not help, because the process that knew it still had to publish is the one that died. Nothing on disk records that an event is missing, so nothing will ever send it.</p>`,
        code: `SELECT id, total FROM orders WHERE id = 41;
--  41 | 59.90
-- topic orders: no event for order 41`,
        lang: 'sql',
        blocks: [order(41, 1, M.other, true), billing()],
        rows: [
          row(['orders', 'id 41', 'committed'], 'live', 'saved'),
          row(['topic orders', 'OrderPlaced 41', 'never sent'], 'dead', 'lost'),
        ],
      },
      {
        title: 'Publish first: event invented',
        body: `<p>Swap the order: publish first, then insert. Checkout sends <code>OrderPlaced 42</code> and Kafka stores it at offset 0. Then the INSERT fails, say on a check constraint, and the transaction rolls back.</p>
<p>Billing reads the event and charges a card for order 42, which does not exist. Either order of the two writes leaves a window in which a crash or an error makes the database and the event stream disagree.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --from-beginning --formatter-property print.key=true
# 42	{"type":"OrderPlaced","orderId":42}`,
        lang: 'shell',
        blocks: [checkout(), order(41, 1), order(42, 2, M.gone, true), event(0, 42, M.message, true), billing()],
        links: [sees('billing', 'k0')],
        rows: [
          row(['orders', 'id 42', 'INSERT failed'], 'dead', 'rolled back'),
          row(['topic orders', 'offset 0: OrderPlaced 42', 'billing reads it'], 'warning', 'invented'),
        ],
      },
      {
        title: 'Make the event a row',
        body: `<p>The fix starts with a table. The <em>outbox</em> is a table in the service's own database that holds events waiting to be published. Each row carries an event id, what the event is about and its key, the event type, and a JSON payload.</p>
<p>These column names are the defaults that Debezium's outbox router expects, which the next lesson uses. The id is what lets a consumer recognise an event it has already handled.</p>`,
        code: `CREATE TABLE outbox (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregatetype text NOT NULL,   -- 'order'
  aggregateid   text NOT NULL,   -- '43', becomes the Kafka key
  type          text NOT NULL,   -- 'OrderPlaced'
  payload       jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);`,
        lang: 'sql',
        blocks: [checkout(true), order(41, 1), event(0, 42), billing()],
        rows: [
          row(['outbox', '(empty)', 'created'], 'unused', 'new table'),
          row(['topic orders', 'offset 0: OrderPlaced 42', 'still there'], 'neutral', 'old'),
        ],
      },
      {
        title: 'Order and event commit together',
        body: `<p>Checkout now writes the order and its outbox row in one transaction. PostgreSQL commits both or neither: if the process dies before <code>COMMIT</code>, both rows vanish, and no event exists for an order that does not exist. This is the <em>transactional outbox</em>.</p>
<p>Checkout no longer talks to Kafka at all. Its only job is one correct database transaction, and keeping two rows consistent is something PostgreSQL already guarantees.</p>`,
        code: `BEGIN;
INSERT INTO orders (id, total) VALUES (43, 59.90);
INSERT INTO outbox (aggregatetype, aggregateid, type, payload)
VALUES ('order', '43', 'OrderPlaced', '{"orderId": 43, "total": 59.90}');
COMMIT;`,
        lang: 'sql',
        blocks: [
          checkout(true),
          order(41, 1),
          order(43, 2, M.other, true),
          outRow(43, 1, M.record, true),
          event(0, 42),
          billing(),
        ],
        links: [pts('o43', 'x43')],
        rows: [
          row(['orders', 'id 43', 'committed'], 'live', 'saved'),
          row(['outbox', 'OrderPlaced 43', 'committed with it'], 'chunk', 'waiting'),
        ],
      },
      {
        title: 'A relay publishes the outbox',
        body: `<p>A separate process, the <em>relay</em>, polls the outbox. In a transaction it locks the oldest rows, sends each to Kafka with <code>aggregateid</code> as the key, and waits for Kafka to confirm the write. <code>SKIP LOCKED</code> lets a second relay copy skip rows the first is busy with.</p>
<p>Here it sends event 43, which Kafka stores at offset 1. The outbox row is still there: the relay has not yet recorded that the send worked.</p>`,
        code: `BEGIN;
SELECT id, aggregateid, type, payload
FROM outbox
ORDER BY created_at
LIMIT 100
FOR UPDATE SKIP LOCKED;
-- for each row: send to Kafka, wait for the confirm`,
        lang: 'sql',
        blocks: [
          order(41, 1),
          order(43, 2),
          outRow(43, 1, M.inflight, true),
          relay(true),
          event(0, 42),
          event(1, 43, M.message, true),
          billing(),
        ],
        links: [pts('x43', 'k1')],
        rows: [
          row(['outbox', 'OrderPlaced 43', 'locked by the relay'], 'new', 'sending'),
          row(['topic orders', 'offset 1: OrderPlaced 43', 'confirmed by Kafka'], 'live', 'stored'),
        ],
      },
      {
        title: 'Delete only after the confirm',
        body: `<p>Once Kafka confirms, the relay deletes the row and commits. The outbox stays small, and any row left in it means one thing: not yet confirmed as published.</p>
<p>The order of these two steps matters as much as before. If the relay committed the delete before sending and then crashed, the event would be lost, exactly as in step 2. Committing the delete only after the confirm means a crash can only cause a repeat. Billing reads event 43 at offset 1.</p>`,
        code: `-- the relay, after Kafka confirmed event 43:
DELETE FROM outbox WHERE aggregateid = '43' AND type = 'OrderPlaced';
COMMIT;`,
        lang: 'sql',
        blocks: [order(41, 1), order(43, 2), relay(), event(0, 42), event(1, 43), billing(true)],
        links: [sees('billing', 'k1')],
        rows: [
          row(['outbox', '(empty)', 'row 43 deleted'], 'unused', 'sent'),
          row(['topic orders', 'offset 1: OrderPlaced 43', 'billing reads it'], 'live', 'stored'),
        ],
      },
      {
        title: 'A crash between send and delete',
        body: `<p>Order 44 takes the same path, but the relay crashes after Kafka confirmed event 44 and before its DELETE committed. The relay's transaction rolls back, so the row is still in the outbox, and no longer locked.</p>
<p>The restarted relay finds the row and sends it again: Kafka now holds event 44 at offsets 2 and 3, with the same event id. The outbox gives <em>at-least-once</em> publishing: no event is lost, and some arrive more than once.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --from-beginning --formatter-property print.key=true
# 42	{"type":"OrderPlaced","orderId":42}
# 43	{"orderId": 43, "total": 59.90}
# 44	{"orderId": 44, "total": 12.00}
# 44	{"orderId": 44, "total": 12.00}`,
        lang: 'shell',
        blocks: [
          order(41, 1),
          order(43, 2),
          order(44, 3),
          outRow(44, 1, M.record, true),
          relay(true),
          event(0, 42),
          event(1, 43),
          event(2, 44),
          event(3, 44, M.message, true),
          billing(),
        ],
        links: [pts('x44', 'k3')],
        rows: [
          row(['outbox', 'OrderPlaced 44', 'delete rolled back'], 'chunk', 'sent again'),
          row(['topic orders', 'offset 2: OrderPlaced 44', 'first send'], 'live', 'stored'),
          row(['topic orders', 'offset 3: OrderPlaced 44', 'same event id'], 'warning', 'duplicate'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'Billing receives the second copy of event 44. What stops it from charging the card twice?',
          options: [
            'Billing has already stored its event id',
            'Kafka drops a second message with the same key',
            'The relay deletes offset 3 from the topic',
          ],
          answer: 0,
          explain:
            'Kafka keeps both copies; billing records each event id in the same transaction as the charge and skips an id it has already processed.',
        },
        title: 'The consumer drops the repeat',
        body: `<p>So billing must be safe to repeat. In the same transaction as the charge, it inserts the event id into a table of processed events. The second copy of 44 hits that table's primary key, inserts nothing, and billing skips the charge.</p>
<p>That is the whole pattern: one local transaction writes the fact and its event, a relay publishes at least once, and each consumer removes duplicates. The next lesson replaces the polling relay with a reader of the database log.</p>`,
        code: `-- billing's database, for each event it receives:
BEGIN;
INSERT INTO processed_events (event_id)
VALUES ('6f1c2d3e-0a4b-4c5d-8e9f-a0b1c2d3e4f5')
ON CONFLICT DO NOTHING;
-- INSERT 0 0 on the second copy: skip the charge
COMMIT;`,
        lang: 'sql',
        blocks: [
          order(41, 1),
          order(43, 2),
          order(44, 3),
          relay(),
          event(0, 42),
          event(1, 43),
          event(2, 44),
          event(3, 44, M.gone, true),
          billing(true),
        ],
        links: [sees('billing', 'k3')],
        rows: [
          row(['outbox', '(empty)', 'row 44 deleted'], 'unused', 'sent'),
          row(['topic orders', 'offset 2: OrderPlaced 44', 'charged once'], 'live', 'handled'),
          row(['topic orders', 'offset 3: OrderPlaced 44', 'id already processed'], 'dead', 'skipped'),
        ],
      },
    ],
  },
  takeaways: [
    'Writing to a database and publishing to a broker from application code is a dual write; a crash in between loses an event or invents one.',
    'The transactional outbox writes the business row and an event row in one local transaction, so both exist or neither does.',
    'A relay reads the outbox, publishes, and deletes or marks a row only after the broker confirms; never the other way round.',
    'A crash between the confirm and the delete republishes the event, so outbox publishing is at least once and consumers must deduplicate by event id.',
  ],
  further: [
    { label: 'PostgreSQL: transactions', href: 'https://www.postgresql.org/docs/current/tutorial-transactions.html' },
    {
      label: 'PostgreSQL: SELECT … FOR UPDATE SKIP LOCKED',
      href: 'https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE',
    },
    {
      label: 'Debezium: outbox event router (outbox table layout)',
      href: 'https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html',
    },
  ],
};
