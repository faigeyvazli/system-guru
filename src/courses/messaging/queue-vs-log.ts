import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: two brokers holding the same three orders. Back: the RabbitMQ queue `orders`, one tile per place in
 * the line. Front: the Kafka topic `orders`, a single log, one tile per offset (0, 1, 2…), the same order on
 * the same screen column as in the queue. Pillars: workers w1, w2 consume the queue (behind it); the consumer
 * groups billing and search read the log (between the floors). Block ids: q1–q3 (queue), k1–k3 (log).
 */

const LOG_X = 5;
const LOG_Y = 5;

const w1 = (focus = false) => pillar('w1', 1.0, -1.8, 'w1', { kind: M.consumer, focus });
const w2 = (focus = false) => pillar('w2', 3.4, -1.8, 'w2', { kind: M.consumer, focus });
const billing = (focus = false) => pillar('billing', 5.6, 2.6, 'billing', { kind: M.consumer, h: 1.1, focus });
const search = (focus = false) => pillar('search', 8.4, 2.6, 'search', { kind: M.consumer, h: 1.1, focus });

type Q = 'ready' | 'unacked' | 'deleted';
const qKind = { ready: M.message, unacked: M.inflight, deleted: M.gone } as const;
const q = (n: number, s: Q, focus = false): Block => tup(`q${n}`, n, qKind[s], `o${n}`, { focus });
const k = (n: number, focus = false): Block => tup(`k${n}`, n, M.message, `o${n}`, { x0: LOG_X, y0: LOG_Y, focus });
const log = (focus = false) => [k(1, focus), k(2, focus), k(3, focus)];

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });
const next = (group: string, n: number): Link => ({ id: `${group}-next`, from: group, to: `k${n}`, kind: 'sees' });

const qRow = (n: number, s: Q, note: string): InspectorRow =>
  row(['queue orders', `o${n}`, note], s === 'ready' ? 'live' : s === 'unacked' ? 'new' : 'dead', s);
const kRow = (n: number, note = 'kept'): InspectorRow =>
  row(['topic orders', `offset ${n - 1} · o${n}`, note], 'live', 'stored');
const gRow = (group: string, offset: number, note: string): InspectorRow =>
  row([`group ${group}`, `next: offset ${offset}`, note], 'neutral', 'position');

export const lesson: Lesson = {
  slug: 'queue-vs-log',
  module: 'why',
  title: 'A queue forgets, a log remembers',
  summary:
    'Send the same three orders to a RabbitMQ queue and to a Kafka topic, then read them. The queue hands each message to one worker and deletes it; the log keeps every message and lets each reader keep its own place. This is a queue versus a log.',
  minutes: 10,
  versions: 'RabbitMQ 4.3 and 4.4, Kafka 4.0 to 4.4',
  prerequisites: ['Calling a service vs leaving it a message'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 5, rows: 1, numbers: false, label: 'RabbitMQ · orders' },
      {
        x: LOG_X,
        y: LOG_Y,
        cols: 5,
        rows: 1,
        label: 'Kafka · orders',
        colLabels: ['0', '1', '2', '3', '4'],
      },
    ],
    legend: legend(
      ['message', 'stored'],
      ['inflight', 'delivered, not acked'],
      ['gone', 'deleted'],
      ['consumer', 'consumer or group'],
    ),
    inspector: {
      title: 'Messages and positions',
      hint: 'from <code>rabbitmqctl list_queues</code> and <code>kafka-consumer-groups.sh --describe</code>',
      columns: ['where', 'message or position', 'note'],
    },
    steps: [
      {
        title: 'Three orders in a queue',
        body: `<p>Three orders wait in a RabbitMQ queue called <code>orders</code>. RabbitMQ offers two <em>queue types</em> for this job: classic, kept on one node, and quorum, copied to several nodes. Both behave the same way in this lesson.</p>
<p>The empty floor in front belongs to Kafka, the other broker this course uses. The same three orders will go there next. Watch what each broker does with a message after someone reads it.</p>`,
        code: `rabbitmqadmin queues declare --name orders \\
  --type quorum --durable true

rabbitmqctl list_queues name type messages_ready
# orders  quorum  3`,
        blocks: [q(1, 'ready', true), q(2, 'ready', true), q(3, 'ready', true)],
        rows: [qRow(1, 'ready', 'waiting'), qRow(2, 'ready', 'waiting'), qRow(3, 'ready', 'waiting')],
      },
      {
        title: 'Each message goes to one consumer',
        body: `<p>Two copies of a worker, <code>w1</code> and <code>w2</code>, consume from the queue. RabbitMQ hands out messages <em>round-robin</em>: o1 to w1, o2 to w2, the next one to w1 again. Each delivery goes to one worker, never to both.</p>
<p>That is the point of a work queue: start more workers and the work spreads across them. o1 and o2 are now delivered but not acknowledged; o3 is still ready.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged consumers
# orders  1  2  2`,
        blocks: [q(1, 'unacked', true), q(2, 'unacked', true), q(3, 'ready'), w1(true), w2(true)],
        links: [to('q1', 'w1'), to('q2', 'w2')],
        rows: [
          qRow(1, 'unacked', 'delivered to w1'),
          qRow(2, 'unacked', 'delivered to w2'),
          qRow(3, 'ready', 'waiting'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'w1 and w2 finish and acknowledge o1 and o2. What does RabbitMQ do with those two messages?',
          options: [
            'Keeps them for a worker that starts later',
            'Deletes them from the queue',
            'Moves them to the back, marked as read',
          ],
          answer: 1,
          explain:
            'To RabbitMQ an acknowledgement means the message was handled and can be discarded, so o1 and o2 leave the queue and no later consumer sees them.',
        },
        title: 'Acknowledged means deleted',
        body: `<p>Both workers finish and acknowledge. To RabbitMQ an acknowledgement means the message can be discarded, so it deletes o1 and o2. Then o3 goes to w1.</p>
<p>A queue works like a to-do list: once an item is done, it is gone. A third worker that starts tomorrow, or a new service that wants the same orders, will never see o1 or o2. Nothing in the queue remembers who read what, because it does not need to.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged consumers
# orders  0  1  2`,
        blocks: [q(1, 'deleted', true), q(2, 'deleted', true), q(3, 'unacked'), w1(), w2()],
        links: [to('q3', 'w1')],
        rows: [
          qRow(1, 'deleted', 'acked by w1'),
          qRow(2, 'deleted', 'acked by w2'),
          qRow(3, 'unacked', 'delivered to w1'),
        ],
      },
      {
        title: 'A log keeps every message',
        body: `<p>The queue is empty now: w1 finished o3 too. The same three orders go to Kafka, which stores them in a <em>log</em>: a list you can only append to, where each new message goes at the end and nothing moves. Kafka calls a named log a topic.</p>
<p>Our topic <code>orders</code> is a single log for now; a later module shows how a topic splits into several. o1, o2 and o3 sit in the order Kafka wrote them.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --create --topic orders --partitions 1
kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders
> o1
> o2
> o3`,
        blocks: [...log(true), w1(), w2()],
        rows: [kRow(1, 'appended'), kRow(2, 'appended'), kRow(3, 'appended')],
      },
      {
        title: 'Reading does not delete',
        body: `<p>A consumer in the group <code>billing</code> reads o1 and o2. Kafka hands them over and deletes nothing. Each message has an <em>offset</em>, its number in the log, counting from 0. Billing has read offsets 0 and 1, so its next one is offset 2.</p>
<p>That one number is the whole record of what billing has read. Kafka stores it for billing; it puts no mark on the messages themselves.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --group billing --from-beginning --max-messages 2
# o1
# o2`,
        blocks: [...log(), w1(), w2(), billing(true)],
        links: [next('billing', 3)],
        rows: [kRow(1, 'read by billing'), kRow(2, 'read by billing'), kRow(3), gRow('billing', 2, 'read 0 and 1')],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'Billing reads next at offset 2. A new group, <code>search</code>, now reads the topic with <code>--from-beginning</code>. Which message does search read first?',
          answer: 'k1',
          explain:
            "Each group keeps its own position, so billing's offset 2 does not matter: a new group with <code>--from-beginning</code> starts at the earliest offset, 0.",
        },
        title: 'A second reader starts at zero',
        body: `<p>A search indexer wants the same orders. It reads as a new <em>consumer group</em>, <code>search</code>: a name under which Kafka keeps one position per log. A new group has no position yet, so <code>--from-beginning</code> starts it at offset 0.</p>
<p>Billing is not affected; each group reads at its own speed. To give two services every message with RabbitMQ, you would bind a second queue and the broker would put a copy in each. A log serves both readers from one copy.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# TOPIC   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# orders  0          2               3               1`,
        blocks: [...log(), w1(), w2(), billing(), search(true)],
        links: [next('billing', 3), next('search', 1)],
        rows: [kRow(1), kRow(2), kRow(3), gRow('billing', 2, 'lag 1'), gRow('search', 0, 'new group')],
      },
      {
        title: 'Rewind and read again',
        body: `<p>Billing finds a bug and must process every order again. With a log it can: stop the billing consumers, move the group's position back to the earliest offset, and start them again. This is a <em>replay</em>.</p>
<p>Kafka resets a group only while none of its consumers run. Without <code>--execute</code> the command only prints the plan. In the queue above, o1 and o2 are gone for good, and no command brings them back.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --group billing --topic orders --reset-offsets --to-earliest --execute
# GROUP    TOPIC   PARTITION  NEW-OFFSET
# billing  orders  0          0`,
        blocks: [k(1, true), k(2), k(3), w1(), w2(), billing(true), search()],
        links: [next('billing', 1), next('search', 1)],
        rows: [kRow(1), kRow(2), kRow(3), gRow('billing', 0, 'rewound'), gRow('search', 0, 'unchanged')],
      },
      {
        title: 'Age, not reading, removes messages',
        body: `<p>A log does not grow forever. Each topic has a <em>retention</em> limit, and Kafka deletes the oldest messages once they pass it, whether anyone read them or not. The default is 7 days, <code>retention.ms=604800000</code>, with no size limit. Kafka drops whole files of old messages at a time, so the cut is not exact to the message.</p>
<p>RabbitMQ has a log too: a stream, an append-only log that consumers can read again until its messages expire.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 \\
  --entity-type topics --entity-name orders --describe --all \\
  | grep retention.ms
# retention.ms=604800000 ...`,
        blocks: [...log(), w1(), w2(), billing(), search()],
        links: [next('billing', 1), next('search', 1)],
        rows: [
          kRow(1, 'until 7 days old'),
          kRow(2, 'until 7 days old'),
          kRow(3, 'until 7 days old'),
          row(['queue orders', 'empty', 'every message acked and deleted'], 'neutral', 'queue'),
        ],
      },
    ],
  },
  takeaways: [
    'A RabbitMQ queue gives each message to one consumer and deletes it once that consumer acknowledges it.',
    'A Kafka topic is a log: reading changes nothing in it, and each consumer group keeps one position, its offset.',
    'Groups read independently, and a group can rewind its offset to replay messages the log still holds.',
    'Messages leave a log by retention (7 days by default, set per topic), not by being read.',
  ],
  further: [
    { label: 'RabbitMQ: Consumers (round-robin delivery)', href: 'https://www.rabbitmq.com/docs/consumers' },
    { label: 'RabbitMQ: Streams', href: 'https://www.rabbitmq.com/docs/streams' },
    {
      label: 'Kafka: Introduction (topics and retention)',
      href: 'https://kafka.apache.org/documentation/#introduction',
    },
    {
      label: 'Kafka: Topic configs (retention.ms)',
      href: 'https://kafka.apache.org/documentation/#topicconfigs',
    },
  ],
};
