import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: two partitions of the topic `orders`, each a floor of two rows. The back row is the log, one tile per
 * offset; the front row holds the group's committed offset (CUR). END stands on the log tile the next message
 * will take. Block ids are positions: a3 = partition 0, offset 3; b2 = partition 1, offset 2. The floor in front
 * is a RabbitMQ queue (q0…q6) for the last step. Pillars: the producer `shop` and the consumer group `billing`.
 */

const P0 = 0;
const P1 = 4;
const QY = 8;
const OFFSETS = ['0', '1', '2', '3', '4', '5', '6', '7'];

/** Message states on a partition: read and committed, read but not committed, or waiting. */
type State = 'done' | 'read' | 'wait';
const KIND: Record<State, Block['kind']> = { done: M.other, read: M.inflight, wait: M.message };

/**
 * One partition: `end` messages (offsets 0…end-1), committed offset `cur`, consumer position `pos`
 * (messages from cur to pos-1 are read but not committed).
 */
const partition = (p: 0 | 1, end: number, cur: number, pos = cur, focus: number[] = []): Block[] => {
  const y0 = p === 0 ? P0 : P1;
  const pre = p === 0 ? 'a' : 'b';
  const msgs = Array.from({ length: end }, (_, i) => {
    const state: State = i < cur ? 'done' : i < pos ? 'read' : 'wait';
    return tup(`${pre}${i}`, i + 1, KIND[state], '', { y0, focus: focus.includes(i) });
  });
  return [
    ...msgs,
    tup(`end${p}`, end + 1, M.offset, 'END', { y0 }),
    tup(`cur${p}`, cur + 1, M.offset, 'CUR', { y0: y0 + 1 }),
  ];
};

const shop = (focus = false) => pillar('shop', 1.2, -2.2, 'shop', { kind: M.producer, h: 1.3, focus });
const billing = (focus = false) => pillar('billing', 5.4, -2.2, 'billing', { kind: M.consumer, h: 1.3, focus });

const writes = (to: string): Link => ({ id: `w-${to}`, from: 'shop', to, kind: 'points' });

/** Queue `billing` in RabbitMQ: `unacked` delivered messages at the head, then `ready` ones. */
const queue = (unacked: number, ready: number): Block[] =>
  Array.from({ length: unacked + ready }, (_, i) =>
    tup(`q${i}`, i + 1, i < unacked ? M.inflight : M.message, '', { y0: QY, focus: true }),
  );

const lag = (where: string, cur: number | string, end: number | string, behind: number) =>
  row(
    [where, String(cur), String(end), String(behind)],
    behind === 0 ? 'live' : 'warning',
    behind === 0 ? 'caught up' : `lag ${behind}`,
  );
const fact = (where: string, value: string, state: InspectorRow['state'], label: string) =>
  row([where, '—', '—', value], state, label);

export const lesson: Lesson = {
  slug: 'consumer-lag',
  module: 'running',
  title: 'How far behind is the consumer',
  summary:
    'Watch a producer write ahead of a consumer group, measure the gap per partition, see why a committed offset trails what was read, and turn a count of messages into minutes. Then count the same thing on a RabbitMQ queue. This is consumer lag.',
  minutes: 9,
  versions: 'Kafka 4.2 to 4.4, RabbitMQ 4.3 and 4.4',
  prerequisites: [
    'A topic is a set of append-only files',
    'Sharing a topic between consumers',
    'Why a consumer says "done"',
  ],
  scene: {
    floors: [
      { x: 0, y: P0, cols: 8, rows: 2, label: 'orders · p0', colLabels: OFFSETS, rowLabels: ['log', 'pos'] },
      { x: 0, y: P1, cols: 8, rows: 2, label: 'orders · p1', colLabels: OFFSETS, rowLabels: ['log', 'pos'] },
      { x: 0, y: QY, cols: 8, rows: 1, label: 'rabbitmq · queue billing', numbers: false },
    ],
    legend: legend(
      ['other', 'committed'],
      ['inflight', 'read, not committed'],
      ['message', 'unread'],
      ['offset', 'END · CUR offsets'],
      ['producer', 'producer'],
      ['consumer', 'group'],
    ),
    inspector: {
      title: 'How far behind',
      hint: 'CURRENT-OFFSET, LOG-END-OFFSET and LAG from <code>kafka-consumer-groups.sh --describe</code>; the queue from <code>rabbitmqctl list_queues</code>',
      columns: ['where', 'committed', 'log end', 'lag'],
    },
    steps: [
      {
        title: 'Where each partition ends',
        body: `<p>Every partition of <code>orders</code> is a numbered log. Its <em>log end offset</em> is the offset the next message will get. Partition 0 holds offsets 0 to 4, so it ends at 5; partition 1 holds 0 to 2 and ends at 3. The <code>END</code> marker stands on that next free tile.</p>
<p>The tools report the end a consumer can read, the high watermark. Once every in-sync replica has the newest message, the two are the same number.</p>`,
        code: `kafka-get-offsets.sh --bootstrap-server localhost:9092 \\
  --topic orders --time -1
# orders:0:5
# orders:1:3`,
        blocks: [...partition(0, 5, 5), ...partition(1, 3, 3), shop(), billing()],
        rows: [lag('orders · p0', 5, 5, 0), lag('orders · p1', 3, 3, 0)],
      },
      {
        title: 'Where the group has read to',
        body: `<p>The consumer group <code>billing</code> saves, for each partition, the offset of the next message it will read: its <em>committed offset</em>. The <code>CUR</code> marker in the front row shows it.</p>
<p><code>kafka-consumer-groups.sh --describe</code> prints both numbers side by side, one line per partition: <code>CURRENT-OFFSET</code> is the committed offset, <code>LOG-END-OFFSET</code> the end. Here they are equal on both partitions. Everything written so far has been read and committed.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# GROUP   TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# billing orders 0          5               5               0
# billing orders 1          3               3               0
# (CONSUMER-ID, HOST and CLIENT-ID columns cut)`,
        blocks: [...partition(0, 5, 5), ...partition(1, 3, 3), shop(), billing(true)],
        rows: [lag('orders · p0', 5, 5, 0), lag('orders · p1', 3, 3, 0)],
      },
      {
        title: 'Lag is the gap',
        body: `<p>The shop writes two orders to partition 0. They take offsets 5 and 6, and <code>END</code> moves to 7. The group has not read them yet, so <code>CUR</code> stays at 5.</p>
<p><em>Consumer lag</em> is the distance between the two: log end offset minus committed offset, counted in messages. Partition 0 is 2 behind; partition 1 is still caught up. The tool computes exactly this subtraction for the <code>LAG</code> column.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# GROUP   TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# billing orders 0          5               7               2
# billing orders 1          3               3               0`,
        blocks: [...partition(0, 7, 5, 5, [5, 6]), ...partition(1, 3, 3), shop(true), billing()],
        links: [writes('a6')],
        rows: [lag('orders · p0', 5, 7, 2), lag('orders · p1', 3, 3, 0)],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The consumer fetches and handles offsets 5 and 6 of partition 0 but has not committed yet. What does <code>LAG</code> show for partition 0?',
          options: ['0', '2', '7'],
          answer: 1,
          explain:
            'Lag is the log end offset minus the committed offset, and the committed offset stays at 5 until the next commit.',
        },
        title: 'Read is not yet committed',
        body: `<p>The consumer fetches offsets 5 and 6 and handles them, but <code>LAG</code> still says 2. It measures from the committed offset, not from what the consumer has read.</p>
<p>With the default <code>enable.auto.commit=true</code>, the consumer commits its position every <code>auto.commit.interval.ms</code>, 5 seconds by default. Until the next commit the reported lag runs a little high. A lag that goes up and down by a few messages between commits is normal.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# GROUP   TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# billing orders 0          5               7               2`,
        blocks: [...partition(0, 7, 5, 7, [5, 6]), ...partition(1, 3, 3), shop(), billing(true)],
        rows: [lag('orders · p0', 5, 7, 2), lag('orders · p1', 3, 3, 0)],
      },
      {
        ask: {
          kind: 'pick',
          prompt: "The consumer's next automatic commit lands. Which block does the commit move?",
          answer: 'cur0',
          explain:
            'A commit saves the consumer position, so <code>CUR</code> on partition 0 moves from 5 to 7 and that partition is caught up.',
        },
        title: 'Each partition has its own lag',
        body: `<p>The commit lands and partition 0 is caught up. Meanwhile the shop writes four orders to partition 1, and its lag is 4.</p>
<p>Lag exists per partition. Dashboards often add the numbers up per topic or per group, and a total of 4 looks harmless. But here all of it sits on one partition, and only one member of the group reads each partition. One stuck consumer, or one message that keeps failing, shows up as one line that keeps growing.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# GROUP   TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# billing orders 0          7               7               0
# billing orders 1          3               7               4`,
        blocks: [...partition(0, 7, 7), ...partition(1, 7, 3, 3, [3, 4, 5, 6]), shop(true), billing()],
        links: [writes('b6')],
        rows: [lag('orders · p0', 7, 7, 0), lag('orders · p1', 3, 7, 4)],
      },
      {
        title: 'Watch the trend',
        body: `<p>One reading of lag says little. A consumer that keeps up but is a few messages behind shows a small number that stays about the same. A consumer that reads slower than producers write shows a number that rises at every sample and never comes back down.</p>
<p>So sample lag regularly and alert on a lag that keeps growing, not on a single high value. The rows here are three samples of partition 1, 30 seconds apart: 2, then 3, then 4.</p>`,
        code: `# sample every 30 s, keep the partition 1 line
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing | awk '$3 == 1'
# billing orders 1  3  5  2
# billing orders 1  3  6  3
# billing orders 1  3  7  4`,
        blocks: [...partition(0, 7, 7), ...partition(1, 7, 3, 3, [3]), shop(), billing(true)],
        rows: [lag('p1 · 12:00:00', 3, 5, 2), lag('p1 · 12:00:30', 3, 6, 3), lag('p1 · 12:01:00', 3, 7, 4)],
      },
      {
        title: 'Messages behind, or minutes behind',
        body: `<p>Four messages behind could mean four milliseconds or four hours. What a user feels is <em>time lag</em>: how old the oldest unread message is.</p>
<p>Kafka's tool reports lag in messages only. To get time, read the message at the committed offset and compare its timestamp with the clock. By default the producer sets that timestamp when it creates the message (<code>CreateTime</code>). Here offset 3 on partition 1 was written at 12:00:00; at 12:01:00 the group is a minute behind.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --partition 1 --offset 3 --max-messages 1 \\
  --formatter-property print.timestamp=true
# CreateTime:1797422400000	{"order":"o17"}`,
        blocks: [...partition(0, 7, 7), ...partition(1, 7, 3, 3, [3]), shop(), billing()],
        rows: [lag('orders · p1', 3, 7, 4), fact('oldest unread', '60 s', 'warning', 'time lag')],
      },
      {
        title: 'RabbitMQ counts queue depth',
        body: `<p>A RabbitMQ queue has no offsets: an acknowledged message is deleted. Its closest measure is <em>queue depth</em>, the messages still in the queue. <code>messages_ready</code> counts those waiting for a consumer, <code>messages_unacknowledged</code> those delivered but not yet acknowledged, and <code>messages</code> is their sum.</p>
<p>The queue <code>billing</code> holds 5 ready and 2 unacknowledged: depth 7. As with Kafka lag, a depth that keeps rising means consumers are slower than publishers.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged messages
# name     messages_ready  messages_unacknowledged  messages
# billing  5               2                        7`,
        blocks: [...partition(0, 7, 7), ...partition(1, 7, 3), shop(), billing(), ...queue(2, 5)],
        rows: [
          fact('billing · ready', '5', 'live', 'ready'),
          fact('billing · unacked', '2', 'new', 'unacked'),
          fact('billing · depth', '7', 'warning', 'depth 7'),
        ],
      },
    ],
  },
  takeaways: [
    'Lag is log end offset minus committed offset, per partition. kafka-consumer-groups.sh --describe shows it as LAG next to CURRENT-OFFSET and LOG-END-OFFSET.',
    'Lag counts from the last commit, so between automatic commits (every 5 seconds by default) it reads a little high.',
    'Look per partition and over time: a small steady lag is fine, one partition whose lag keeps growing is not.',
    'Kafka reports lag in messages; for lag in time, read the timestamp of the message at the committed offset.',
    'In RabbitMQ the equivalent is queue depth: messages_ready plus messages_unacknowledged.',
  ],
  further: [
    {
      label: 'Kafka operations: checking consumer position',
      href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/',
    },
    { label: 'Kafka consumer configs', href: 'https://kafka.apache.org/44/configuration/consumer-configs/' },
    { label: 'RabbitMQ monitoring: queue metrics', href: 'https://www.rabbitmq.com/docs/monitoring' },
    { label: 'rabbitmqctl list_queues', href: 'https://www.rabbitmq.com/docs/man/rabbitmqctl.8' },
  ],
};
