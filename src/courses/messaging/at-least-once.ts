import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: back, the RabbitMQ queue `payments`, one tile per place in the line (m41, m42 are the messages for
 * orders 41 and 42). Front, the worker's database table `charges`, one tile per row (c1 is the first charge
 * for order 41, c2 the duplicate). The worker pillar stands behind the queue and turns grey while it is crashed.
 */

const DB_X = 2;
const DB_Y = 3;

const worker = (up: boolean, focus = false) =>
  pillar('worker', 1.5, -1.8, 'worker', { kind: up ? M.consumer : M.gone, focus });

type S = 'ready' | 'unacked' | 'deleted';
const mKind = { ready: M.message, unacked: M.inflight, deleted: M.gone } as const;
const m = (order: 41 | 42, s: S, focus = false): Block => tup(`m${order}`, order - 40, mKind[s], `${order}`, { focus });
const c = (n: 1 | 2, opts: { gone?: boolean; focus?: boolean } = {}): Block =>
  tup(`c${n}`, n, opts.gone ? M.gone : M.record, '41', { x0: DB_X, y0: DB_Y, focus: opts.focus });

const deliver = (order: 41 | 42): Link => ({ id: `d${order}`, from: `m${order}`, to: 'worker', kind: 'points' });
const writes = (n: 1 | 2): Link => ({ id: `w${n}`, from: 'worker', to: `c${n}`, kind: 'points' });

const pill = { ready: 'live', unacked: 'new', deleted: 'dead' } as const;
const mRow = (order: number, s: S, note: string): InspectorRow =>
  row(['queue payments', `order ${order}`, note], pill[s], s);
const cRow = (n: number, note: string, state: InspectorRow['state'] = 'chunk', label = 'row'): InspectorRow =>
  row(['table charges', `row ${n}: order 41, 2500`, note], state, label);

export const lesson: Lesson = {
  slug: 'at-least-once',
  module: 'why',
  title: 'What "at least once" really promises',
  summary:
    'A worker charges a card, crashes before it says "done", and RabbitMQ delivers the same payment again. Then the order is reversed and a message is lost instead. These are delivery semantics: at least once and at most once.',
  minutes: 10,
  versions: 'RabbitMQ 4.3 and 4.4, Kafka 4.0 to 4.4',
  prerequisites: ['Calling a service vs leaving it a message', 'A queue forgets, a log remembers'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'queue payments' },
      { x: DB_X, y: DB_Y, cols: 4, rows: 1, numbers: false, label: 'db · charges' },
    ],
    legend: legend(
      ['message', 'ready'],
      ['inflight', 'delivered, not acked'],
      ['gone', 'deleted or crashed'],
      ['record', 'row in charges'],
      ['consumer', 'worker'],
    ),
    inspector: {
      title: 'Queue and database',
      hint: 'from <code>rabbitmqctl list_queues</code> and <code>SELECT * FROM charges</code>',
      columns: ['where', 'item', 'note'],
    },
    steps: [
      {
        title: 'Two payments wait',
        body: `<p>Two messages wait in the <code>payments</code> queue, for orders 41 and 42. A worker will charge a card for each one and write a row to its database table <code>charges</code>, the floor in front.</p>
<p>Brokers, networks and workers can fail at any moment. A <em>delivery guarantee</em> says what you can count on when they do: at most once (never twice, maybe never), at least once (never lost, maybe twice), or exactly once. This lesson shows the first two.</p>`,
        code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# payments  2  0`,
        blocks: [m(41, 'ready', true), m(42, 'ready', true), worker(true)],
        rows: [mRow(41, 'ready', 'waiting'), mRow(42, 'ready', 'waiting')],
      },
      {
        title: 'Delivered, not yet acknowledged',
        body: `<p>The worker consumes with <em>manual acknowledgements</em>: RabbitMQ counts a delivery as successful only when the worker says so. It delivers order 41 and keeps the message, marked unacknowledged, until that answer comes.</p>
<p>The worker must acknowledge on the same channel it received the message on. Until it does, the message stays in the queue, set aside for this worker. Order 42 waits behind it.</p>`,
        code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# payments  1  1`,
        blocks: [m(41, 'unacked', true), m(42, 'ready'), worker(true)],
        links: [deliver(41)],
        rows: [mRow(41, 'unacked', 'delivered to the worker'), mRow(42, 'ready', 'waiting')],
      },
      {
        title: 'The work is done',
        body: `<p>The worker charges the card for order 41 and inserts a row into <code>charges</code>. As far as the customer is concerned, the job is finished: they paid.</p>
<p>The acknowledgement is a separate step, a message the worker still has to send back to RabbitMQ. Between the database commit and that acknowledgement there is a gap. It may last a millisecond, but a process can be killed, run out of memory or lose its network in any millisecond.</p>`,
        code: `psql -c "SELECT order_id, amount FROM charges;"
#  order_id | amount
#        41 |   2500`,
        blocks: [m(41, 'unacked'), m(42, 'ready'), worker(true), c(1, { focus: true })],
        links: [deliver(41), writes(1)],
        rows: [mRow(41, 'unacked', 'still not acked'), mRow(42, 'ready', 'waiting'), cRow(1, 'card charged')],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The worker crashes now, after the database commit and before its acknowledgement. What does RabbitMQ do with order 41?',
          options: [
            'Puts it back as ready for the next consumer',
            'Keeps it unacknowledged until the worker returns',
            'Deletes it, since it was delivered once',
          ],
          answer: 0,
          explain:
            'When the connection closes, RabbitMQ requeues every delivery on it that was not acknowledged, because it cannot know the card was already charged.',
        },
        title: 'Crash before the ack',
        body: `<p>The worker crashes right there, before its acknowledgement leaves. Its connection to RabbitMQ closes, and RabbitMQ <em>requeues</em> every delivery on that connection that was not acknowledged: order 41 goes back to ready, in its old place when that is possible.</p>
<p>RabbitMQ cannot know the card was charged. All it knows is that nobody said "done", so it keeps the message for the next consumer.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged consumers
# payments  2  0  0`,
        blocks: [m(41, 'ready', true), m(42, 'ready'), worker(false, true), c(1)],
        rows: [mRow(41, 'ready', 'requeued'), mRow(42, 'ready', 'waiting'), cRow(1, 'card charged')],
      },
      {
        title: 'The message is marked',
        body: `<p>Look at the head of the queue before the worker comes back. Order 41 now carries the <em>redelivered</em> flag: RabbitMQ sets it to true on a message it has delivered before, and to false on a first delivery.</p>
<p>The flag only says "this may have been processed already". It cannot say whether the earlier attempt finished. And the next delivery may go to any consumer of the queue, not only to the one that crashed.</p>`,
        code: `rabbitmqadmin get messages --queue payments --count 1 \\
  --ack-mode ack_requeue_true
# order 41, redelivered: true   (ack_requeue_true puts it back)`,
        blocks: [m(41, 'ready', true), m(42, 'ready'), worker(false), c(1)],
        rows: [
          mRow(41, 'ready', 'redelivered: true'),
          mRow(42, 'ready', 'redelivered: false'),
          cRow(1, 'card charged'),
        ],
      },
      {
        title: 'Charged twice',
        body: `<p>The worker restarts, receives order 41 again, charges the card and inserts a second row. This time the acknowledgement arrives, and RabbitMQ deletes the message.</p>
<p>This is <em>at-least-once delivery</em>: acknowledge only after the work, and no message is ever lost, but a crash in the gap means some are processed twice. The RabbitMQ docs say it plainly: consumers must be prepared to handle redeliveries.</p>`,
        code: `psql -c "SELECT order_id, amount FROM charges;"
#  order_id | amount
#        41 |   2500
#        41 |   2500`,
        blocks: [m(41, 'deleted', true), m(42, 'ready'), worker(true, true), c(1), c(2, { focus: true })],
        links: [writes(2)],
        rows: [
          mRow(41, 'deleted', 'acked on the second try'),
          mRow(42, 'ready', 'waiting'),
          cRow(1, 'first charge'),
          cRow(2, 'same order again', 'warning', 'duplicate'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The worker now takes order 42 with automatic acknowledgement, then crashes before charging. What happens to order 42?',
          options: [
            'It is requeued with redelivered set to true',
            'It waits unacknowledged until the worker returns',
            'It is gone, and the card is never charged',
          ],
          answer: 2,
          explain:
            'In automatic acknowledgement mode RabbitMQ counts a message as delivered the moment it sends it, so nothing is left to requeue after the crash.',
        },
        title: 'Ack first: at most once',
        body: `<p>Now reverse the order for 42: acknowledge first, work after. In automatic acknowledgement mode RabbitMQ counts a message as delivered the moment it sends it, and drops it from the queue; its docs call this mode unsafe. Fetching with <code>ack_requeue_false</code> does the same.</p>
<p>The worker crashes before charging. Order 42 is gone from the queue and has no row in <code>charges</code>. This is <em>at-most-once delivery</em>: never twice, but sometimes never.</p>`,
        code: `rabbitmqadmin get messages --queue payments --count 1 \\
  --ack-mode ack_requeue_false
# order 42: removed from the queue as it is fetched

rabbitmqctl list_queues name messages_ready messages_unacknowledged
# payments  0  0`,
        blocks: [m(42, 'deleted', true), worker(false, true), c(1), c(2)],
        rows: [
          mRow(42, 'deleted', 'acked before the work: lost'),
          cRow(1, 'first charge'),
          cRow(2, 'same order again', 'warning', 'duplicate'),
        ],
      },
      {
        title: 'Kafka has the same gap',
        body: `<p>A Kafka consumer faces the same choice, with a saved offset in place of an acknowledgement. Process the messages, then save the position: a crash in between means the next consumer reads them again, at least once. Save the position first, then process: a crash loses them, at most once.</p>
<p>Kafka's design docs state that it guarantees at-least-once delivery by default. Different brokers, different words, the same gap between doing the work and recording it.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group payments
# CURRENT-OFFSET is the saved position:
# after a crash, the group starts reading there again`,
        blocks: [worker(true), c(1), c(2)],
        rows: [cRow(1, 'first charge'), cRow(2, 'same order again', 'warning', 'duplicate')],
      },
      {
        title: 'Make the repeat harmless',
        body: `<p>Losing a payment is worse than seeing one twice, so most systems choose at least once and make the consumer <em>idempotent</em>: doing the work twice leaves the same result as doing it once. Here a unique constraint on <code>order_id</code> means the second row is never written; the worker treats the error as "already done" and acknowledges.</p>
<p>The card charge needs the same protection at the bank, usually a key sent with the request. That is "exactly once" in practice, and a later lesson builds it.</p>`,
        code: `psql -c "INSERT INTO charges (order_id, amount) VALUES (41, 2500);"
# ERROR:  duplicate key value violates unique constraint
#         "charges_order_id_key"`,
        blocks: [worker(true), c(1), c(2, { gone: true, focus: true })],
        rows: [cRow(1, 'the only charge', 'chunk', 'row'), cRow(2, 'rejected by the constraint', 'dead', 'refused')],
      },
    ],
  },
  takeaways: [
    'With manual acknowledgements RabbitMQ keeps a delivered message until the consumer acks it, and requeues it if the connection closes first.',
    'A requeued message comes back with redelivered set to true; the flag says "maybe processed", never "certainly".',
    'Ack after the work and you get at least once (duplicates possible); ack before it and you get at most once (losses possible).',
    'Kafka has the same choice with committed offsets. The usual answer is at least once plus an idempotent consumer.',
  ],
  further: [
    {
      label: 'RabbitMQ: Consumer acknowledgements and publisher confirms',
      href: 'https://www.rabbitmq.com/docs/confirms',
    },
    { label: 'Kafka: Message delivery semantics', href: 'https://kafka.apache.org/documentation/#semantics' },
    { label: 'RabbitMQ: rabbitmqadmin v2 (get, publish)', href: 'https://www.rabbitmq.com/docs/management-cli' },
  ],
};
