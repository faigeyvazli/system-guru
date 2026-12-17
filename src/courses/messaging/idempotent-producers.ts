import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the back floor is Kafka partition orders-0, one tile per offset (0..6). The front floor is a RabbitMQ
 * queue, one tile per position, head on the left. Block ids: k0..k6 are the records at offsets 0..6, `retry` is a
 * resent batch that never gets an offset, r1/r2 are messages in the RabbitMQ queue. `app` is the Kafka producer,
 * `state` is what the partition leader remembers about it (producer id and last sequence), `pub` is the RabbitMQ
 * publisher. Producer ids are examples.
 */

const Q_X = 4;
const Q_Y = 4;

const app = (label: string, focus = false) => pillar('app', 0.3, -1.9, label, { kind: M.producer, focus });
const pub = (focus = false) => pillar('pub', 8.4, 2.4, 'pub', { kind: M.producer, focus });
const state = (label: string, focus = false): Block => ({
  id: 'state',
  x: 2.2,
  y: -1.6,
  w: 1.5,
  kind: M.record,
  label,
  focus,
});

const k = (n: number, label: string, opts: { kind?: Block['kind']; focus?: boolean } = {}) =>
  tup(`k${n}`, n + 1, opts.kind ?? M.message, label, { focus: opts.focus });
const q = (n: number, id: string, label: string, opts: { kind?: Block['kind']; focus?: boolean } = {}) =>
  tup(id, n, opts.kind ?? M.message, label, { x0: Q_X, y0: Q_Y, focus: opts.focus });

/** The records already on the partition before each step. */
const first = [k(0, 'pay1'), k(1, 'pay2')];
const pay3 = (focus = false) => k(2, 'pay3', { focus });
const dup3 = (focus = false) => k(3, 'pay3', { focus });

const r = (where: string, value: string, pid: string, seq: string, state: InspectorRow['state'], label?: string) =>
  row([where, value, pid, seq], state, label);
const base = [r('offset 0', 'pay1', '—', '—', 'live', 'stored'), r('offset 1', 'pay2', '—', '—', 'live', 'stored')];
const row3 = r('offset 2', 'pay3', '—', '—', 'live', 'stored');
const row3dup = r('offset 3', 'pay3', '—', '—', 'warning', 'duplicate');

const same = (id: string, from: string, to: string): Link => ({ id, from, to, kind: 'points' });

export const lesson: Lesson = {
  slug: 'idempotent-producers',
  module: 'delivery',
  title: 'Sending twice without writing twice',
  summary:
    'A reply gets lost, the producer sends again, and the log holds the same payment twice. Watch Kafka number every batch so the broker can drop the copy, and see what RabbitMQ promises instead. This is an idempotent producer, next to publisher confirms.',
  minutes: 10,
  versions: 'Kafka 4.0 to 4.4, RabbitMQ 4.0 to 4.4',
  prerequisites: ['What "at least once" really promises', 'When the broker says "written"'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 7, rows: 1, label: 'orders · p0', colLabels: ['0', '1', '2', '3', '4', '5', '6'] },
      { x: Q_X, y: Q_Y, cols: 5, rows: 1, numbers: false, label: 'RabbitMQ · orders' },
    ],
    legend: legend(
      ['message', 'stored'],
      ['inflight', 'resent, not stored yet'],
      ['gone', 'dropped copy'],
      ['record', 'what the leader remembers'],
      'producer',
    ),
    inspector: {
      title: 'Records and their numbers',
      hint: 'producer ids are examples; <code>kafka-transactions.sh describe-producers</code> shows them',
      columns: ['where', 'value', 'producer id', 'sequence'],
    },
    steps: [
      {
        title: 'An ack that never arrives',
        body: `<p>The producer sends the payment <code>pay3</code> with <code>acks=all</code>. The partition leader writes it at offset 2, waits for the in-sync replicas and sends back a success reply. The reply is lost on the network.</p>
<p>All the producer sees is a request that timed out. It cannot tell whether the failure happened before the write or after it. Kafka's design notes compare this to an insert with an auto-generated key: you cannot know if the row is there.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --request-required-acks all
> pay3
# written at offset 2; the reply was lost on the way back`,
        blocks: [...first, pay3(true), app('app', true)],
        links: [same('w3', 'app', 'k2')],
        rows: [...base, row3],
      },
      {
        title: 'A blind retry writes it twice',
        body: `<p>The client library does not give up after one timeout. It resends the failed batch, by default until <code>delivery.timeout.ms</code>, 2 minutes, runs out: <code>retries</code> defaults to 2147483647.</p>
<p>With idempotence switched off, the leader has no way to recognise the resend. It appends it like any new record, at offset 3. Every consumer of the partition now reads the same payment twice. This is the <em>duplicate</em> that at-least-once delivery allows.</p>`,
        code: `# a producer with idempotence switched off
kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --producer-property enable.idempotence=false

kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --from-beginning --property print.offset=true
# Offset:2  pay3
# Offset:3  pay3`,
        blocks: [...first, pay3(), dup3(true), app('app')],
        links: [same('w3b', 'app', 'k3')],
        rows: [...base, row3, row3dup],
      },
      {
        title: 'A producer id and a counter',
        body: `<p>Now the producer starts with <code>enable.idempotence=true</code>, the default. The broker hands it a number, its producer id, here 7. The producer then counts the batches it sends to each partition, 0, 1, 2 and so on, and puts that sequence number on every batch.</p>
<p>This makes it an <em>idempotent producer</em>: sending the same batch again has no further effect. The partition leader keeps, per producer id, the sequence numbers of the last 5 batches it appended. <code>pay4</code> goes out as sequence 0 and lands at offset 4.</p>`,
        code: `kafka-transactions.sh --bootstrap-server localhost:9092 \\
  describe-producers --topic orders --partition 0
# ProducerId  ProducerEpoch  ...  LastSequence  ...
# 7           0                   0`,
        blocks: [...first, pay3(), dup3(), k(4, 'pay4', { focus: true }), app('pid 7', true), state('pid7 s0', true)],
        links: [same('w4', 'app', 'k4')],
        rows: [...base, row3, row3dup, r('offset 4', 'pay4', '7', '0', 'new', 'stored')],
      },
      {
        title: 'The same lost ack, numbered',
        body: `<p>The producer sends <code>pay5</code> as sequence 1. The leader appends it at offset 5 and remembers that producer 7 has reached sequence 1. Again the reply is lost.</p>
<p>From the producer's side nothing has changed: a timeout, so it resends the batch. The difference is that the resend carries the same producer id and the same sequence number, 1. The client never renumbers a batch it is retrying.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders
> pay5
# offset 5, sequence 1; the reply was lost, the client resends`,
        blocks: [
          ...first,
          pay3(),
          dup3(),
          k(4, 'pay4'),
          k(5, 'pay5', { focus: true }),
          { ...tup('retry', 6, M.inflight, 'pay5'), y: -1.1, focus: true },
          app('pid 7'),
          state('pid7 s1', true),
        ],
        links: [same('rs', 'app', 'retry')],
        rows: [
          ...base,
          row3,
          row3dup,
          r('offset 4', 'pay4', '7', '0', 'live', 'stored'),
          r('offset 5', 'pay5', '7', '1', 'new', 'stored'),
          r('resend', 'pay5', '7', '1', 'neutral', 'in flight'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The resend carries producer id 7 and sequence 1, a batch the leader has already appended. What does the leader do with it?',
          options: [
            'Appends it again at offset 6',
            'Writes nothing and reports success',
            'Refuses it, so the producer fails',
          ],
          answer: 1,
          explain:
            'The leader keeps the last 5 batches of each producer id, finds sequence 1 among them, appends nothing and replies with the first copy’s offset, 5.',
        },
        title: 'The broker drops the copy',
        body: `<p>The leader compares the resend with what it remembers. Producer 7 at sequence 1 is a batch it already appended, so it writes nothing. It replies with the offset of the first copy, 5, as if this were the original reply.</p>
<p>The producer now gets its success, and the log holds <code>pay5</code> once. A sequence number that skips ahead would be refused instead, so batches also stay in order with up to 5 requests in flight per connection.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --offset 4 --partition 0 \\
  --property print.offset=true
# Offset:4  pay4
# Offset:5  pay5     (once)`,
        blocks: [
          ...first,
          pay3(),
          dup3(),
          k(4, 'pay4'),
          k(5, 'pay5'),
          { ...tup('retry', 6, M.gone, 'pay5'), y: -1.1, focus: true },
          app('pid 7'),
          state('pid7 s1'),
        ],
        links: [same('dup', 'retry', 'k5')],
        rows: [
          ...base,
          row3,
          row3dup,
          r('offset 4', 'pay4', '7', '0', 'live', 'stored'),
          r('offset 5', 'pay5', '7', '1', 'live', 'stored'),
          r('resend', 'pay5', '7', '1', 'dead', 'dropped'),
        ],
      },
      {
        title: 'On by default, easily switched off',
        body: `<p>Idempotence needs three producer settings: <code>acks=all</code>, <code>retries</code> above 0 and <code>max.in.flight.requests.per.connection</code> at most 5. All three are the defaults.</p>
<p>Set <code>acks=1</code> and leave <code>enable.idempotence</code> alone, and the producer quietly switches idempotence off, with one line in its log. Set <code>enable.idempotence=true</code> yourself and the same conflict stops the producer at startup with a <code>ConfigException</code>. Writing it out is the safer choice.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --request-required-acks 1
# INFO Idempotence will be disabled because acks is set to 1,
#      not set to 'all'.

# producer.properties
enable.idempotence=true   # a conflict now fails loudly`,
        blocks: [...first, pay3(), dup3(), k(4, 'pay4'), k(5, 'pay5'), app('pid 7', true), state('pid7 s1')],
        rows: [
          ...base,
          row3,
          row3dup,
          r('offset 4', 'pay4', '7', '0', 'live', 'stored'),
          r('offset 5', 'pay5', '7', '1', 'live', 'stored'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The application restarts and calls <code>send()</code> for <code>pay5</code> again, with idempotence still on. What does the leader do?',
          options: ['Drops it as a copy of offset 5', 'Rejects it as out of sequence', 'Appends it as a new record'],
          answer: 2,
          explain:
            'The restarted producer gets a new producer id and starts again at sequence 0, so the leader cannot tell this send from a new payment.',
        },
        title: 'What it cannot catch',
        body: `<p>The broker only drops copies the client library itself resends. If the application restarts, the new producer gets a new id, 8, and starts again at sequence 0. If your code calls <code>send()</code> a second time for the same payment, that is a new batch with a new number.</p>
<p>Either way the leader sees a new batch and appends it. Kafka promises no duplicates within one producer session only. A copy from your own retry logic still reaches the log.</p>`,
        code: `# the app restarts and sends pay5 again
kafka-transactions.sh --bootstrap-server localhost:9092 \\
  describe-producers --topic orders --partition 0
# ProducerId  ...  LastSequence
# 7                1
# 8                0`,
        blocks: [
          ...first,
          pay3(),
          dup3(),
          k(4, 'pay4'),
          k(5, 'pay5'),
          k(6, 'pay5', { focus: true }),
          app('pid 8', true),
          state('pid8 s0', true),
        ],
        links: [same('w6', 'app', 'k6')],
        rows: [
          r('offset 5', 'pay5', '7', '1', 'live', 'stored'),
          r('offset 6', 'pay5', '8', '0', 'warning', 'duplicate'),
        ],
      },
      {
        title: 'RabbitMQ confirms instead',
        body: `<p>A RabbitMQ publisher can put its channel into confirm mode. Both sides then count the messages published on that channel, and the broker answers each one with a <code>basic.ack</code> carrying its number. These are <em>publisher confirms</em>.</p>
<p>The ack means the broker has taken responsibility: every queue the message was routed to has accepted it, persistent messages on durable queues are on disk, and a quorum queue has it on a majority of its replicas. Until then, the publisher keeps its own copy.</p>`,
        code: `rabbitmqctl list_queues name type messages
# orders  quorum  1

# publisher side, in the client library:
# confirm.select, publish pay6, wait for basic.ack`,
        blocks: [
          ...first,
          pay3(),
          dup3(),
          k(4, 'pay4'),
          k(5, 'pay5'),
          k(6, 'pay5'),
          q(1, 'r1', 'pay6', { focus: true }),
          pub(true),
        ],
        links: [same('p1', 'pub', 'r1')],
        rows: [r('queue head', 'pay6', '', 'tag 1', 'live', 'confirmed')],
      },
      {
        title: 'A lost confirm means a resend',
        body: `<p>The connection drops after the queue stored <code>pay6</code> but before the ack reached the publisher. The RabbitMQ guide is direct about what comes next: after recovering, the publisher should send again every message it holds no confirm for.</p>
<p>The broker has no producer id or sequence check on queues, so the queue now holds <code>pay6</code> twice. The guide's advice is the same as for Kafka beyond one session: consumers must deduplicate, or handle a message twice without harm.</p>`,
        code: `rabbitmqctl list_queues name messages_ready
# orders  2
# (pay6, then pay6 again)`,
        blocks: [
          ...first,
          pay3(),
          dup3(),
          k(4, 'pay4'),
          k(5, 'pay5'),
          k(6, 'pay5'),
          q(1, 'r1', 'pay6'),
          q(2, 'r2', 'pay6', { focus: true }),
          pub(true),
        ],
        links: [same('p2', 'pub', 'r2')],
        rows: [
          r('queue head', 'pay6', '', 'tag 1', 'live', 'stored'),
          r('queue 2nd', 'pay6', '', 'tag 1 again', 'warning', 'duplicate'),
        ],
      },
    ],
  },
  takeaways: [
    'A lost reply leaves the sender unable to tell if the write happened, so any retry can create a duplicate.',
    'An idempotent Kafka producer stamps each batch with a producer id and a per-partition sequence number; the leader drops a resend it has already appended and returns the original offset.',
    'Idempotence is on by default in Kafka 4.x, but acks other than all or retries=0 switch it off silently unless you set enable.idempotence=true.',
    'It covers the client library’s own resends within one producer session, not an application restart or a second send() call.',
    'RabbitMQ publisher confirms tell the publisher a message is safe; a resend after a lost confirm can still duplicate it.',
  ],
  further: [
    {
      label: 'Kafka design: message delivery semantics',
      href: 'https://kafka.apache.org/44/design/design/#message-delivery-semantics',
    },
    {
      label: 'Kafka producer configs: enable.idempotence, retries',
      href: 'https://kafka.apache.org/44/configuration/producer-configs/',
    },
    {
      label: 'RabbitMQ: consumer acknowledgements and publisher confirms',
      href: 'https://www.rabbitmq.com/docs/confirms',
    },
    { label: 'RabbitMQ: reliability guide', href: 'https://www.rabbitmq.com/docs/reliability' },
  ],
};
