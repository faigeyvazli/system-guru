import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the topic `orders` with two partitions, each a row of tiles, one tile per offset (p0 at the back, p1 in
 * front). Block ids are positions: a0 = partition 0, offset 0; b1 = partition 1, offset 1. The small floor in front
 * holds partition 0's segment files (f0 = the segment that starts at offset 0, f5 = the one that starts at 5).
 * Pillars: the shop service that produces, and two consumers (ship, mail).
 */

const P1_Y = 3;
const FILES_X = 4;
const FILES_Y = 6;

/** Partition 0, offsets 0..6: the order each offset holds. */
const P0 = ['o1', 'o3', 'o4', 'o6', 'o7', 'o9', 'o10'];
/** Partition 1, offsets 0..2. */
const P1 = ['o2', 'o5', 'o8'];

const p0 = (count: number, focus: number[] = []): Block[] =>
  P0.slice(0, count).map((v, i) => tup(`a${i}`, i + 1, M.message, v, { focus: focus.includes(i) }));
const p1 = (count: number, focus: number[] = []): Block[] =>
  P1.slice(0, count).map((v, i) => tup(`b${i}`, i + 1, M.message, v, { y0: P1_Y, focus: focus.includes(i) }));

const shop = (focus = false) => pillar('shop', 1.2, -1.7, 'shop', { kind: M.producer, h: 1.5, focus });
const ship = (focus = false) => pillar('ship', 4.6, -1.7, 'ship', { kind: M.consumer, h: 1.2, focus });
const mail = (focus = false) => pillar('mail', 6.4, -1.7, 'mail', { kind: M.consumer, h: 1.2, focus });

const file = (id: string, n: number, label: string, focus = false) =>
  tup(id, n, M.record, label, { x0: FILES_X, y0: FILES_Y, focus });

const writes = (...to: string[]): Link[] => to.map((t) => ({ id: `w-${t}`, from: 'shop', to: t, kind: 'points' }));
const reads = (from: string, to: string): Link => ({ id: `r-${from}`, from, to, kind: 'sees' });

const fact = (what: string, value: string, meaning: string, state: InspectorRow['state'] = 'neutral', label?: string) =>
  row([what, value, meaning], state, label);

const offsets = Array.from({ length: 8 }, (_, i) => String(i));

export const lesson: Lesson = {
  slug: 'partitions-offsets',
  module: 'log',
  title: 'A topic is a set of append-only files',
  summary:
    'Watch messages land at the end of two logs, get numbered, get read twice without being removed, and end up in files on the broker’s disk. These are partitions, offsets and segments.',
  minutes: 10,
  versions: 'Kafka 4.2 to 4.4',
  prerequisites: ['A queue forgets, a log remembers', 'Running a shell command'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, label: 'orders · p0', colLabels: offsets },
      { x: 0, y: P1_Y, cols: 8, rows: 1, label: 'orders · p1', colLabels: offsets },
      { x: FILES_X, y: FILES_Y, cols: 3, rows: 1, label: 'p0 · files', numbers: false },
    ],
    legend: legend(
      ['message', 'stored message'],
      ['record', 'segment file'],
      ['producer', 'producer'],
      ['consumer', 'consumer'],
    ),
    inspector: {
      title: 'Partitions and files',
      hint: 'from <code>kafka-get-offsets.sh</code> and the partition directory; order values are examples',
      columns: ['what', 'value', 'meaning'],
    },
    steps: [
      {
        title: 'A topic split into partitions',
        body: `<p>Kafka keeps messages in topics, named streams such as <code>orders</code>. A topic is not one file. It is split into <em>partitions</em>: separate logs, each kept in order on its own, which can live on different brokers.</p>
<p>Here <code>orders</code> gets two partitions, numbered 0 and 1. Both are empty. You choose the count when you create the topic. You can add partitions later, but Kafka cannot remove them.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 --create \\
  --topic orders --partitions 2 --replication-factor 1
# Created topic orders.`,
        blocks: [shop()],
        rows: [
          fact('partition 0', 'empty', 'next message gets offset 0', 'unused', 'empty'),
          fact('partition 1', 'empty', 'next message gets offset 0', 'unused', 'empty'),
        ],
      },
      {
        title: 'New messages go on the end',
        body: `<p>The shop service is a producer: it sends each message to one partition, and the broker adds it to the end of that partition. Nothing is inserted in the middle and nothing is changed later. Each partition is an <em>append-only log</em>.</p>
<p>Each line below has a key before the colon, and the key picks the partition: order 1 went to partition 0, order 2 to partition 1, order 3 to partition 0. The lesson on keys shows how.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --reader-property parse.key=true \\
  --reader-property key.separator=:
> c4:o1
> c1:o2
> c9:o3`,
        blocks: [...p0(2, [1]), ...p1(1, [0]), shop(true)],
        links: writes('a1', 'b0'),
        rows: [
          fact('partition 0', 'o1, o3', 'appended in this order', 'live', '2 messages'),
          fact('partition 1', 'o2', 'appended', 'live', '1 message'),
        ],
      },
      {
        title: 'An offset is a position',
        body: `<p>The broker numbers every message in a partition as it appends it: 0, 1, 2 and so on. That number is the message's <em>offset</em>, its position in the log. It never changes and is never reused.</p>
<p>Offsets count per partition. Offset 2 in partition 0 is order 4; offset 2 in partition 1 is order 8, a different message. So a message's full address is topic, partition and offset. <code>kafka-get-offsets.sh</code> prints the offset the next message will get.</p>`,
        code: `kafka-get-offsets.sh --bootstrap-server localhost:9092 \\
  --topic orders
# orders:0:5
# orders:1:3`,
        blocks: [...p0(5, [2]), ...p1(3, [2]), shop()],
        rows: [
          fact('partition 0', 'offsets 0–4', 'next offset: 5', 'live', '5 messages'),
          fact('partition 1', 'offsets 0–2', 'next offset: 3', 'live', '3 messages'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'The shipping service reads partition 0 from offset 0 and stops after three messages. Which message will it read next?',
          answer: 'a3',
          explain:
            'It has read offsets 0, 1 and 2, so its position is 3: the next message it reads is order 6 at offset 3 of partition 0.',
        },
        title: 'Reading leaves the log alone',
        body: `<p>A consumer reads a partition by asking for messages from an offset onwards. The shipping service reads partition 0 from offset 0 and gets orders 1, 3 and 4. It then remembers offset 3: its <em>position</em>, the offset of the next message it will read.</p>
<p>The broker removes nothing. The three messages stay in the log, exactly as before. Reading a log is like reading a book with a bookmark: the pages stay where they are.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --partition 0 --offset earliest \\
  --max-messages 3 --formatter-property print.offset=true
# Offset:0\to1
# Offset:1\to3
# Offset:2\to4`,
        blocks: [...p0(5, [3]), ...p1(3), ship(true)],
        links: [reads('ship', 'a3')],
        rows: [
          fact('ship', 'position 3', 'read offsets 0, 1, 2', 'live', 'reading'),
          fact('partition 0', 'offsets 0–4', 'all still stored', 'live', 'kept'),
        ],
      },
      {
        title: 'Each reader keeps its own place',
        body: `<p>A mail service now reads the same partition from the start. It has read order 1, so its position is 1, while the shipping service is still at 3. Neither one moves the other.</p>
<p>Because reading changes nothing in the log, any number of consumers can read one partition, each at its own speed, and a consumer can go back to an old offset and read again. A queue cannot do this: there, a message read and acknowledged is gone.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --partition 0 --offset earliest \\
  --max-messages 1 --formatter-property print.offset=true
# Offset:0\to1`,
        blocks: [...p0(5, [1, 3]), ...p1(3), ship(), mail(true)],
        links: [reads('ship', 'a3'), reads('mail', 'a1')],
        rows: [
          fact('ship', 'position 3', 'reads on from offset 3', 'live', 'reading'),
          fact('mail', 'position 1', 'reads on from offset 1', 'live', 'reading'),
        ],
      },
      {
        title: 'A partition is a directory',
        body: `<p>On the broker's disk, each partition is a directory named after the topic and the partition number: <code>orders-0</code>. Inside, the log is stored as <em>segments</em>: files of messages, each named after the first offset it holds, padded to 20 digits.</p>
<p>Each segment comes as a set: a <code>.log</code> file with the messages, an <code>.index</code> file and a <code>.timeindex</code> file. Partition 0 has one segment so far, starting at offset 0.</p>`,
        code: `ls /tmp/kraft-combined-logs/orders-0/
# 00000000000000000000.index
# 00000000000000000000.log
# 00000000000000000000.timeindex
# (plus leader-epoch-checkpoint, partition.metadata)`,
        blocks: [...p0(5), ...p1(3), file('f0', 1, 'seg0', true)],
        rows: [
          fact('…00.log', 'offsets 0–4', 'the messages', 'chunk', 'segment'),
          fact('…00.index', 'offset → byte', 'finds an offset in .log', 'chunk', 'index'),
          fact('…00.timeindex', 'time → offset', 'finds a moment in time', 'chunk', 'index'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt: "Partition 0's first segment reaches its size limit after offset 4. Where do orders 9 and 10 go?",
          options: [
            'Into the first segment, past its limit',
            'Into a new segment, after deleting the first',
            'Into a new segment that starts at offset 5',
          ],
          answer: 2,
          explain:
            'Kafka closes the full segment and starts a new active one, named after the next offset, 5; the closed segment stays until retention deletes it.',
        },
        title: 'The active segment rolls',
        body: `<p>Kafka writes only to the newest segment, the <em>active segment</em>. When it reaches <code>segment.bytes</code>, 1 GiB by default, or is older than <code>segment.ms</code>, 7 days by default, Kafka closes it and starts a new one, named after the next offset.</p>
<p>In this small example the first segment closed after offset 4, so orders 9 and 10 went into <code>00000000000000000005.log</code>. Closed segments are never written again; later, retention deletes them whole.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 --describe \\
  --all --entity-type topics --entity-name orders | grep segment
#   segment.bytes=1073741824 sensitive=false synonyms={...}
#   segment.ms=604800000 sensitive=false synonyms={...}
# (other segment.* settings trimmed)`,
        blocks: [...p0(7, [5, 6]), ...p1(3), file('f0', 1, 'seg0'), file('f5', 2, 'seg5', true)],
        rows: [
          fact('…00.log', 'offsets 0–4', 'closed, read-only', 'chunk', 'closed'),
          fact('…05.log', 'offsets 5–6', 'active: new writes go here', 'new', 'active'),
        ],
      },
      {
        title: 'Finding offset 6 in the files',
        body: `<p>The shipping service asks for offset 6. Segment names give the first offset of each file, so the broker picks <code>…05.log</code>, the last one starting at or before 6. Its <em>offset index</em> maps some offsets to byte positions in the file, so the broker jumps close to offset 6 and reads forward from there.</p>
<p>The <code>.timeindex</code> does the same for timestamps, so a consumer can also ask where a given moment starts.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --partition 0 --offset 6 \\
  --max-messages 1 --formatter-property print.offset=true
# Offset:6\to10`,
        blocks: [...p0(7, [6]), ...p1(3), ship(true), file('f0', 1, 'seg0'), file('f5', 2, 'seg5', true)],
        links: [reads('ship', 'a6')],
        rows: [
          fact('request', 'offset 6', 'from ship', 'neutral', 'fetch'),
          fact('segment', '…05.log', 'first offset 5 ≤ 6', 'chunk', 'picked'),
          fact('.index', 'offset → byte', 'jump, then read forward', 'chunk', 'index'),
        ],
      },
    ],
  },
  takeaways: [
    'A topic is a set of partitions. Each partition is its own append-only log, kept in order on its own.',
    'An offset is a message’s position in its partition: numbered from 0, never changed, never reused. Topic, partition and offset together name one message.',
    'Consumers read from an offset and keep their own position. Reading removes nothing, so many readers can share a partition and any of them can read again.',
    'On disk a partition is a directory of segments: .log, .index and .timeindex files named after their first offset. Only the active segment is written; it rolls at segment.bytes (1 GiB) or segment.ms (7 days).',
  ],
  further: [
    { label: 'Kafka docs: log implementation', href: 'https://kafka.apache.org/44/implementation/log/' },
    {
      label: 'Kafka docs: topic configs (segment.bytes, segment.ms)',
      href: 'https://kafka.apache.org/44/configuration/topic-configs/',
    },
    { label: 'Kafka docs: basic operations', href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/' },
    {
      label: 'LogFileUtils.java (segment file names)',
      href: 'https://github.com/apache/kafka/blob/4.4/storage/src/main/java/org/apache/kafka/storage/internals/log/LogFileUtils.java',
    },
  ],
};
