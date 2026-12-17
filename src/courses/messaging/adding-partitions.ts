import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the topic `orders`, one floor per partition, one tile per offset. Partition 2 is the floor in front; it is
 * empty until step 3 adds it. Block ids are positions (p1o3 = partition 1, offset 3); labels are message keys
 * (customer ids). The partitions follow Kafka's default partitioner, murmur2(key) mod the partition count,
 * computed for these keys: c9 → 0 and 0, c2 → 1 and 1, c1 → 1 with two partitions, 2 with three.
 * Pillars: the producer and the members C1–C3 of the group `billing`.
 */

const Y = [0, 3, 6];
const OFFSETS = ['0', '1', '2', '3', '4', '5', '6', '7'];

/** Keys at each offset, per partition, over the whole lesson. */
const LOG = [['c9', 'c9', 'c9'], ['c2', 'c1', 'c2', 'c1', 'c2'], ['c1']];

type Kind = 'wait' | 'read' | 'now';
const KIND: Record<Kind, Block['kind']> = { wait: M.message, read: M.other, now: M.inflight };

/**
 * Partition `p` with its first `count` messages; offsets below `readTo` are read, `now` is being handled.
 */
const part = (p: 0 | 1 | 2, count: number, readTo = 0, now: number[] = [], focus: number[] = []): Block[] =>
  LOG[p].slice(0, count).map((key, i) =>
    tup(`p${p}o${i}`, i + 1, KIND[now.includes(i) ? 'now' : i < readTo ? 'read' : 'wait'], key, {
      y0: Y[p],
      focus: focus.includes(i),
    }),
  );

const producer = (focus = false) => pillar('prod', 0.6, -2.2, 'producer', { kind: M.producer, h: 1.3, focus });
const X = { C1: 3.2, C2: 4.5, C3: 5.8 } as const;
type Member = keyof typeof X;
const member = (id: Member, opts: { idle?: boolean; focus?: boolean } = {}) =>
  pillar(id, X[id], -2.2, id, { kind: opts.idle ? M.other : M.consumer, h: 1.3, focus: opts.focus ?? false });
const members = (c3Idle: boolean, focus: Member[] = []) =>
  (['C1', 'C2', 'C3'] as Member[]).map((m) => member(m, { idle: m === 'C3' && c3Idle, focus: focus.includes(m) }));

const reads = (m: Member, p: number, offset: number): Link => ({
  id: `r-${m}`,
  from: m,
  to: `p${p}o${offset}`,
  kind: 'sees',
});
const writes = (p: number, offset: number): Link => ({
  id: `w-${p}-${offset}`,
  from: 'prod',
  to: `p${p}o${offset}`,
  kind: 'points',
});

const fact = (what: string, before: string, after: string, state: InspectorRow['state'] = 'neutral', label?: string) =>
  row([what, before, after], state, label);
const key = (k: string, before: string, after: string) =>
  before === after || after === '—'
    ? fact(`key ${k}`, before, after, 'live', after === '—' ? 'key' : 'stays')
    : fact(`key ${k}`, before, after, 'warning', 'moves');

export const lesson: Lesson = {
  slug: 'adding-partitions',
  module: 'running',
  title: 'Adding partitions to a busy topic',
  summary:
    'Grow a two-partition topic to three to give an idle consumer work. Watch old messages stay where they are, one key start landing in the new partition, its order break across the change, and the count refuse to go back down. This is repartitioning and the key movement it causes.',
  minutes: 10,
  versions: 'Kafka 4.2 to 4.4',
  prerequisites: ['Same key, same order', 'Sharing a topic between consumers', 'How far behind is the consumer'],
  scene: {
    floors: [
      { x: 0, y: Y[0], cols: 8, rows: 1, label: 'orders · p0', colLabels: OFFSETS },
      { x: 0, y: Y[1], cols: 8, rows: 1, label: 'orders · p1', colLabels: OFFSETS },
      { x: 0, y: Y[2], cols: 8, rows: 1, label: 'orders · p2 (added in step 3)', colLabels: OFFSETS },
    ],
    legend: legend(
      ['message', 'waiting (label: key)'],
      ['inflight', 'being handled'],
      ['other', 'read, or idle member'],
      ['producer', 'producer'],
      ['consumer', 'group member'],
    ),
    inspector: {
      title: 'Before and after',
      hint: 'partitions from murmur2(key) mod count, computed for these keys; member output from <code>kafka-consumer-groups.sh</code>',
      columns: ['what', 'before', 'after'],
    },
    steps: [
      {
        title: 'Keys pick a partition by hash',
        body: `<p>The topic <code>orders</code> has two partitions, and every order carries the customer id as its key. The producer's default partitioner hashes the key with murmur2 and takes the result modulo the partition count. With two partitions, customer <code>c9</code> lands in partition 0, <code>c2</code> and <code>c1</code> in partition 1.</p>
<p>That is why each customer's orders stay in order: they all sit in one partition. The front floor is empty; partition 2 does not exist yet.</p>`,
        code: `printf 'c9:paid\\nc2:paid\\nc1:paid\\n' | \\
  kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --reader-property parse.key=true \\
  --reader-property key.separator=:`,
        blocks: [...part(0, 3, 3), ...part(1, 4, 1), producer(), ...members(true)],
        rows: [key('c9', 'p0', '—'), key('c2', 'p1', '—'), key('c1', 'p1', '—')],
      },
      {
        title: 'Three members, two partitions',
        body: `<p>Partition 1 falls behind, so the team starts a third copy of the billing service. But in a consumer group each partition is read by exactly one member. Two partitions keep at most two members busy; <code>C3</code> joins and gets nothing.</p>
<p>The partition count is the ceiling on a group's <em>parallelism</em>, how many members can read at the same time. Raising that ceiling is the usual reason to add partitions.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing --members
# GROUP   CONSUMER-ID  HOST  CLIENT-ID  #PARTITIONS
# billing C1-...       ...   C1         1
# billing C2-...       ...   C2         1
# billing C3-...       ...   C3         0`,
        blocks: [...part(0, 3, 3), ...part(1, 4, 1, [1]), producer(), ...members(true, ['C3'])],
        links: [reads('C2', 1, 1)],
        rows: [fact('C1', 'p0', '—'), fact('C2', 'p1', '—'), fact('C3', 'nothing', '—', 'warning', 'idle')],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The team runs <code>kafka-topics.sh --alter --partitions 3</code>. What happens to the orders of <code>c1</code> already in partition 1?',
          options: [
            'Kafka rehashes them into partition 2',
            'Kafka copies them to partition 2 as well',
            'They stay in partition 1',
          ],
          answer: 2,
          explain:
            'Adding partitions creates an empty partition and moves no existing message, so the older orders of <code>c1</code> keep their offsets in partition 1.',
        },
        title: 'The alter adds an empty partition',
        body: `<p><em>Repartitioning</em> means changing a topic's partition count. <code>kafka-topics.sh --alter --partitions 3</code> creates partition 2. It starts empty, at offset 0.</p>
<p>Nothing else moves. Kafka does not copy or rehash a single existing message: the older orders of <code>c1</code> stay in partition 1, at offsets 1 and 3. Only messages written from now on can use the new partition, and only once producers and consumers learn that it exists.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --alter --topic orders --partitions 3

kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  TopicId: ...  PartitionCount: 3  ...`,
        blocks: [...part(0, 3, 3), ...part(1, 4, 1, [1], [1, 3]), producer(), ...members(true)],
        rows: [fact('partition count', '2', '3', 'new', 'grown'), fact('existing messages', 'p0, p1', 'p0, p1')],
      },
      {
        title: 'Same key, new partition',
        body: `<p>Once the producer refreshes its metadata, within <code>metadata.max.age.ms</code> (5 minutes by default), it takes the hash modulo 3 instead of 2. For <code>c9</code> and <code>c2</code> the answer happens not to change. For <code>c1</code> it does: its next order, a refund, goes to partition 2.</p>
<p>This is <em>key movement</em>. Any key whose hash gives a different remainder moves, and the old messages of that key stay behind in the old partition.</p>`,
        code: `printf 'c1:refunded\\nc2:paid\\n' | \\
  kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --reader-property parse.key=true \\
  --reader-property key.separator=:`,
        blocks: [
          ...part(0, 3, 3),
          ...part(1, 5, 1, [1], [4]),
          ...part(2, 1, 0, [], [0]),
          producer(true),
          ...members(true),
        ],
        links: [writes(2, 0), writes(1, 4)],
        rows: [key('c9', 'p0', 'p0'), key('c2', 'p1', 'p1'), key('c1', 'p1', 'p2')],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            '<code>C3</code> gets partition 2 after the refund was written, and the group has no committed offset there. With the default <code>auto.offset.reset</code>, does <code>C3</code> read the refund?',
          options: [
            'No, it starts at the end and skips it',
            'Yes, a new partition is read from offset 0',
            'Only after the producer sends it again',
          ],
          answer: 0,
          explain:
            'The default is <code>latest</code>, which starts at the log end, so a message written before the group noticed the new partition is skipped.',
        },
        title: 'Who reads partition 2, from where',
        body: `<p>The group learns about partition 2 at the next heartbeat with the consumer protocol, or at its next metadata refresh, up to 5 minutes, with the classic protocol. <code>C3</code> gets it. The group has no committed offset there, so <code>auto.offset.reset</code> decides where to start.</p>
<p>The default, <code>latest</code>, starts at the end and skips the refund written before <code>C3</code> arrived. <code>by_duration:PT6M</code>, available since Kafka 4.0, starts 6 minutes back and reads it.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# GROUP   TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# billing orders 2          -               1               -`,
        blocks: [
          ...part(0, 3, 3),
          ...part(1, 5, 1, [1]),
          ...part(2, 1, 0, [], [0]),
          producer(),
          ...members(false, ['C3']),
        ],
        links: [reads('C3', 2, 0)],
        rows: [
          fact('C3', 'nothing', 'p2', 'live', 'busy'),
          fact('auto.offset.reset', 'latest', 'by_duration:PT6M'),
          fact('p2 offset 0 (c1)', 'skipped', 'read', 'warning', 'at risk'),
        ],
      },
      {
        title: 'Order per key breaks',
        body: `<p><code>C3</code> has one message to read and handles the refund for <code>c1</code> at once. <code>C2</code> is still working through the backlog of partition 1, where the earlier orders of <code>c1</code> wait at offsets 1 and 3. The refund is handled before the payment it refunds.</p>
<p>Kafka keeps order inside one partition, never across two. For every key that moved, order holds before the change and after it, but not across it.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# GROUP   TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# billing orders 1          1               5               4
# billing orders 2          1               1               0`,
        blocks: [
          ...part(0, 3, 3),
          ...part(1, 5, 1, [1], [1, 3]),
          ...part(2, 1, 1, [], [0]),
          producer(),
          ...members(false),
        ],
        links: [reads('C2', 1, 1)],
        rows: [
          fact('c1 payment', 'p1 offset 1', 'waiting', 'warning', 'later'),
          fact('c1 refund', 'p2 offset 0', 'handled', 'dead', 'first'),
        ],
      },
      {
        title: 'There is no way back',
        body: `<p>Undoing the change is not possible. Kafka does not support reducing the number of partitions of a topic: the controller refuses any count that is not an increase.</p>
<p>So the partition count only grows, and every increase moves some keys again. A topic whose consumers rely on order per key should have its count chosen once, with room for the number of consumers it may need in a few years.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --alter --topic orders --partitions 2
# Error while executing topic command : The topic orders
# currently has 3 partition(s); 2 would not be an increase.`,
        blocks: [...part(0, 3, 3), ...part(1, 5, 5), ...part(2, 1, 1), producer(), ...members(false)],
        rows: [fact('partition count', '3', '2: refused', 'dead', 'error')],
      },
      {
        title: 'Start a new topic instead',
        body: `<p>When a different count is needed and order per key matters, one way is a new topic. Create <code>orders-v2</code> with the new count and point producers at it. Let the consumers finish what is left in <code>orders</code>, then move them to <code>orders-v2</code>.</p>
<p>Every key then has all its older messages read before any newer one. The price is a short pause in reading new orders, and a migration to plan, rather than one command.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --create --topic orders-v2 --partitions 6 \\
  --replication-factor 3`,
        blocks: [...part(0, 3, 3), ...part(1, 5, 5), ...part(2, 1, 1), producer(), ...members(false)],
        rows: [
          fact('orders', '3 partitions', 'drained, then retired', 'dead', 'old'),
          fact('orders-v2', '—', '6 partitions', 'new', 'new'),
        ],
      },
    ],
  },
  takeaways: [
    'kafka-topics.sh --alter --partitions can only raise the count; Kafka cannot reduce it.',
    'Adding partitions moves no data. New messages use the new count, so any key whose hash gives a new remainder lands in a different partition.',
    "A key's older messages stay in the old partition, so its order is not kept across the change.",
    'A new partition has no committed offset; with auto.offset.reset=latest, messages written before the group notices it are skipped. by_duration avoids that.',
    'If order per key matters, choose the count up front, or move to a new topic and drain the old one first.',
  ],
  further: [
    {
      label: 'Kafka operations: modifying topics',
      href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/',
    },
    {
      label: 'Kafka consumer configs: auto.offset.reset',
      href: 'https://kafka.apache.org/44/configuration/consumer-configs/',
    },
    {
      label: 'BuiltInPartitioner (key hash) in apache/kafka',
      href: 'https://github.com/apache/kafka/blob/trunk/clients/src/main/java/org/apache/kafka/clients/producer/internals/BuiltInPartitioner.java',
    },
  ],
};
