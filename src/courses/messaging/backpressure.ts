import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: two floors. The back one is what the broker stores: first a Kafka partition (k0…k7, one tile per
 * offset), then, from step 5, a RabbitMQ queue (q0…q9, head on the left). The front one is what the consumer holds
 * in memory: a fetched Kafka batch (f0…f3, copies of k0…k3) or RabbitMQ deliveries not yet acknowledged, which
 * glide there from the queue under their own ids. `nack` is a publish the queue refused. Pillars: the producer and
 * the consumer.
 */

const BY = 0;
const CX = 2;
const CY = 3;

const producer = (focus = false) => pillar('prod', 0.4, -2.2, 'producer', { kind: M.producer, h: 1.3, focus });
const consumer = (gone = false, focus = false) =>
  pillar('cons', 5.6, -2.2, 'consumer', { kind: gone ? M.gone : M.consumer, h: 1.3, focus });

/** Kafka partition: offsets 0…count-1, the first `deleted` removed by retention. */
const log = (count: number, deleted = 0, focus: number[] = []): Block[] =>
  Array.from({ length: count }, (_, i) =>
    tup(`k${i}`, i + 1, i < deleted ? M.gone : M.message, '', { y0: BY, focus: focus.includes(i) }),
  );

/** A fetched Kafka batch in the consumer's memory: copies of offsets 0…n-1. */
const batch = (n: number, focus = false): Block[] =>
  Array.from({ length: n }, (_, i) => tup(`f${i}`, i + 1, M.inflight, String(i), { x0: CX, y0: CY, focus }));

/**
 * RabbitMQ: messages q{first}…q{last}. The first `unacked` of them are delivered and sit with the consumer;
 * the rest are ready in the queue, head first.
 */
const rabbit = (first: number, last: number, unacked: number, focus: number[] = []): Block[] => {
  const out: Block[] = [];
  for (let id = first, n = 0; id <= last; id++, n++) {
    const delivered = n < unacked;
    const tile = delivered ? n + 1 : n - unacked + 1;
    out.push(
      tup(`q${id}`, tile, delivered ? M.inflight : M.message, '', {
        x0: delivered ? CX : 0,
        y0: delivered ? CY : BY,
        focus: focus.includes(id),
      }),
    );
  }
  return out;
};

const sends = (to: string): Link => ({ id: `s-${to}`, from: 'prod', to, kind: 'points' });

const fact = (
  what: string,
  value: string,
  meaning: string,
  state: InspectorRow['state'] = 'neutral',
  label = 'setting',
) => row([what, value, meaning], state, label);

export const lesson: Lesson = {
  slug: 'backpressure',
  module: 'running',
  title: 'When consumers cannot keep up',
  summary:
    'A producer writes four times faster than its consumer can work. Watch where the backlog goes: Kafka lets the consumer pull at its own pace and keeps the rest in the log, RabbitMQ caps deliveries, slows or blocks publishers and can refuse new messages. This is backpressure.',
  minutes: 10,
  versions: 'Kafka 4.2 to 4.4, RabbitMQ 4.3 and 4.4',
  prerequisites: ['How far behind is the consumer', 'Why a consumer says "done"', 'Sharing a topic between consumers'],
  scene: {
    floors: [
      { x: 0, y: BY, cols: 8, rows: 1, label: 'stored on the broker', numbers: false },
      { x: CX, y: CY, cols: 4, rows: 1, label: 'consumer memory', numbers: false },
    ],
    legend: legend(
      ['message', 'stored, waiting'],
      ['inflight', 'with the consumer, not done'],
      ['gone', 'deleted or refused'],
      ['producer', 'producer'],
      ['consumer', 'consumer'],
    ),
    inspector: {
      title: 'Limits in play',
      hint: 'defaults from the Kafka consumer and topic configs and the RabbitMQ docs; rates are examples',
      columns: ['setting or count', 'value', 'meaning'],
    },
    steps: [
      {
        title: 'The reader is slower',
        body: `<p>A producer writes 200 messages a second to a Kafka topic; its consumer can handle 50. Every second the backlog grows by 150, so each minute adds 9,000 messages of lag. Something has to give: storage fills up, messages are dropped, or the sender slows down.</p>
<p>That last answer is <em>backpressure</em>: a signal that travels back from the slow end to the fast one and makes it wait. Kafka and RabbitMQ answer this question differently.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# ... CURRENT-OFFSET  LOG-END-OFFSET  LAG
# ... 4500            9000            4500
# one minute later:
# ... 7500            21000           13500`,
        blocks: [...log(7), producer(true), consumer()],
        links: [sends('k6')],
        rows: [
          fact('producer', '200/s', 'messages written', 'neutral', 'example'),
          fact('consumer', '50/s', 'messages handled', 'neutral', 'example'),
          fact('backlog', '+150/s', 'grows every second', 'warning', 'growing'),
        ],
      },
      {
        title: 'Kafka: the consumer pulls',
        body: `<p>A Kafka consumer <em>pulls</em>: it asks the broker for data, and the broker never sends more than asked. One fetch returns at most <code>max.partition.fetch.bytes</code> per partition, 1 MiB by default, and <code>fetch.max.bytes</code> in total, 50 MiB. Each call to <code>poll()</code> then hands the application at most <code>max.poll.records</code>, 500 by default.</p>
<p>A slow consumer simply asks less often. The rest waits in the log, and the producer is not slowed at all.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --group billing \\
  --command-property max.poll.records=100`,
        blocks: [...log(7), ...batch(4, true), producer(), consumer(false, true)],
        rows: [
          fact('max.partition.fetch.bytes', '1 MiB', 'per partition, per fetch'),
          fact('fetch.max.bytes', '50 MiB', 'per fetch'),
          fact('max.poll.records', '500', 'records per poll()'),
          fact('fetched batch', '4', 'in the consumer', 'new', 'in memory'),
        ],
      },
      {
        title: 'Too slow between two polls',
        body: `<p>The consumer must call <code>poll()</code> again within <code>max.poll.interval.ms</code>, 5 minutes by default. If handling one batch takes longer, the consumer is considered failed: it leaves the group and its partitions go to another member.</p>
<p>That member starts from the last committed offset, so the slow batch is handled a second time, and may be too slow again. Fewer records per poll or faster handling fixes this; only raising the timeout hides it.</p>`,
        code: `grep "poll timeout has expired" consumer.log
# ... consumer poll timeout has expired. This means the time
# between subsequent calls to poll() was longer than the
# configured max.poll.interval.ms ...`,
        blocks: [...log(7, 0, [0, 1, 2, 3]), producer(), consumer(true, true)],
        rows: [
          fact('max.poll.interval.ms', '300000', '5 minutes between polls'),
          fact('consumer', 'left group', 'partitions reassigned', 'dead', 'failed'),
          fact('offsets 0–3', 'not committed', 'read again by the next member', 'warning', 'again'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The producer keeps writing and the restarted consumer falls further behind than <code>retention.ms</code>, 7 days by default. What happens to the oldest messages it never read?',
          options: [
            'Kafka deletes them by age anyway',
            'Kafka keeps them until the group reads them',
            'Kafka slows the producer until the group catches up',
          ],
          answer: 0,
          explain:
            'Retention removes old log segments by age whether or not any consumer has read them, so a group that falls that far behind loses those messages.',
        },
        title: 'Retention sets how far behind',
        body: `<p>A slow Kafka consumer never slows the producer: the log takes every write and the backlog is only lag. The limit is <em>retention</em>, how long a topic keeps messages: <code>retention.ms</code>, 7 days by default. Kafka deletes old segments by age whether or not anyone has read them.</p>
<p>A consumer that falls more than 7 days behind loses the oldest messages it never read. Here offsets 0 and 1 are deleted while the restarted consumer is still behind them.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 \\
  --entity-type topics --entity-name orders \\
  --describe --all | grep retention.ms
#   retention.ms=604800000 sensitive=false synonyms={...}`,
        blocks: [...log(8, 2, [0, 1]), producer(), consumer()],
        links: [sends('k7')],
        rows: [
          fact('retention.ms', '604800000', '7 days, then deleted'),
          fact('offsets 0–1', 'deleted', 'never read by the group', 'dead', 'lost'),
        ],
      },
      {
        title: 'RabbitMQ pushes, up to a limit',
        body: `<p>Now the same pair over a RabbitMQ queue. RabbitMQ pushes messages to a consumer as they arrive, so the consumer needs a brake. That brake is the <em>prefetch count</em>: the most unacknowledged deliveries the broker allows on a channel. The client sets it with <code>basic.qos</code>.</p>
<p>With a prefetch of 3, three messages wait in the consumer and the other five stay ready in the queue. Each acknowledgement lets one more through. The broker still keeps every delivered message until it is acknowledged.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged
# name   messages_ready  messages_unacknowledged
# tasks  5               3`,
        blocks: [...rabbit(0, 7, 3, [0, 1, 2]), producer(), consumer(false, true)],
        rows: [
          fact('prefetch count', '3', 'set by the consumer'),
          fact('messages_unacknowledged', '3', 'with the consumer', 'new', 'unacked'),
          fact('messages_ready', '5', 'waiting in the queue', 'live', 'ready'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'The consumer acknowledges one delivery, so the prefetch of 3 lets one more through. New messages join the queue on the right. Which waiting message does the broker deliver next?',
          answer: 'q3',
          explain:
            'A queue delivers in the order messages were enqueued, so the message at its head, <code>q3</code>, goes to the consumer next.',
        },
        title: 'Flow control slows a fast publisher',
        body: `<p>Inside the node, a queue has to store each message, and a quorum queue also copies it to other nodes. A publisher can send faster than that work gets done. RabbitMQ then applies <em>flow control</em>: it pauses reading from that connection and resumes it, several times a second.</p>
<p>No configuration is needed. The connection shows the state <code>flow</code>, and to the client it looks like a slower network. Here the queue still grows, but more slowly.</p>`,
        code: `rabbitmqctl list_connections name state
# 172.18.0.5:51334 -> 172.18.0.2:5672  flow`,
        blocks: [...rabbit(1, 9, 3, [8, 9]), producer(true), consumer()],
        links: [sends('q9')],
        rows: [
          fact('connection state', 'flow', 'publishing throttled', 'warning', 'flow'),
          fact('messages_ready', '6', 'waiting in the queue', 'live', 'ready'),
        ],
      },
      {
        title: 'Alarms block publishers',
        body: `<p>A queue that keeps growing uses memory and disk. When memory use passes <code>vm_memory_high_watermark</code>, 0.6 of the detected RAM by default, or free disk space drops below <code>disk_free_limit</code>, 50 MB by default, the node raises a <em>resource alarm</em>.</p>
<p>It then stops reading from every connection that publishes; their state becomes <code>blocked</code>. Connections that only consume keep receiving, so the queue can drain. An alarm on one node blocks publishers across the whole cluster.</p>`,
        code: `rabbitmq-diagnostics alarms
rabbitmqctl list_connections name state
# 172.18.0.5:51334 -> 172.18.0.2:5672  blocked`,
        blocks: [...rabbit(2, 9, 3, [2, 3, 4]), producer(true), consumer()],
        rows: [
          fact('vm_memory_high_watermark', '0.6', 'of RAM, then alarm'),
          fact('disk_free_limit', '50 MB', 'free disk, then alarm'),
          fact('publishing connection', 'blocked', 'until the alarm clears', 'warning', 'blocked'),
          fact('consuming connection', 'running', 'deliveries continue', 'live', 'running'),
        ],
      },
      {
        title: 'A bounded queue says no',
        body: `<p>A limit on the queue itself pushes back sooner. A policy with <code>max-length</code> caps the messages waiting in the queue; with <code>overflow</code> set to <code>reject-publish</code>, a full queue refuses new ones. A publisher that uses <em>publisher confirms</em>, acknowledgements from broker to publisher, gets a <code>basic.nack</code> and can retry later or slow down.</p>
<p>Without <code>overflow</code>, the default <code>drop-head</code> makes room by dropping, or dead-lettering, the oldest messages instead.</p>`,
        code: `rabbitmqctl set_policy tasks-limit "^tasks$" \\
  '{"max-length":8,"overflow":"reject-publish"}' \\
  --apply-to queues`,
        blocks: [
          ...rabbit(2, 12, 3),
          tup('nack', 9, M.gone, 'nack', { y0: BY, focus: true }),
          producer(true),
          consumer(),
        ],
        links: [sends('nack')],
        rows: [
          fact('max-length', '8', 'ready messages at most'),
          fact('messages_ready', '8', 'queue is full', 'warning', 'full'),
          fact('next publish', 'basic.nack', 'refused, publisher told', 'dead', 'refused'),
        ],
      },
    ],
  },
  takeaways: [
    'Backpressure carries "slow down" from a slow consumer back to the producer. Without it, a backlog grows until something runs out.',
    'A Kafka consumer pulls at its own pace (max.poll.records, fetch sizes); the producer is never slowed, and retention, 7 days by default, decides how far behind a consumer can fall.',
    'A Kafka consumer that takes longer than max.poll.interval.ms (5 minutes) between polls leaves the group, and its batch is handled again.',
    'RabbitMQ pushes, capped by prefetch; it throttles fast publishers with flow control and blocks them on memory (0.6 of RAM) or disk (50 MB free) alarms.',
    'A max-length queue with reject-publish refuses new messages with basic.nack, the most direct way to push back on the producer.',
  ],
  further: [
    { label: 'Kafka consumer configs', href: 'https://kafka.apache.org/44/configuration/consumer-configs/' },
    { label: 'RabbitMQ memory and disk alarms', href: 'https://www.rabbitmq.com/docs/alarms' },
    { label: 'RabbitMQ flow control', href: 'https://www.rabbitmq.com/docs/flow-control' },
    { label: 'RabbitMQ queue length limit', href: 'https://www.rabbitmq.com/docs/maxlength' },
  ],
};
